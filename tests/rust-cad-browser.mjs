import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSyntheticGlb, buildSyntheticFbx7500 } from './rust-cad-fixtures.mjs';

import { makeGlb, makeRvm, makeFbx } from './rust-cad-qualification-fixtures.mjs';
import { performance } from 'node:perf_hooks';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = createServer((req, res) => {
  try {
    const rel = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = path.resolve(root, '.' + (rel === '/' ? '/index.html' : rel));
    if (!file.startsWith(root + path.sep) || !statSync(file).isFile()) throw Error('not found');
    res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', e => { errors.push(String(e)); console.error('PAGE', e); });
  page.on('console', m => { if (m.type() === 'error' && !/favicon|404|WebGL context lost/.test(m.text())) { errors.push(m.text()); console.error('CONSOLE', m.text()); } });
  page.on('requestfailed', req => console.error('REQUEST', req.url(), req.failure()?.errorText));
  await page.route(/unpkg\.com\/three@0\.160\.1\//, route => route.fulfill({
    path: path.join(process.env.THREE_PACKAGE_ROOT, route.request().url().split('three@0.160.1/')[1]),
    contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' },
  }));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const shell = page.locator('.json-viewer-shell');
  const input = page.locator('[data-rust-file-input]');
  const status = page.locator('.json-viewer-status-text');
  const action = name => page.locator(`[data-action="${name}"]`).first().evaluate(el => el.click());
  const waitLoaded = format => page.waitForFunction(f => document.querySelector('.json-viewer-status-text').textContent.startsWith(`Rust [${f}]`), format);
  const upload = (name, buffer) => input.setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
  try { await input.waitFor({ state: 'attached' }); } catch (err) { console.error((await page.locator('body').innerText()).slice(0, 1600)); throw err; }
  await action('load-sample');
  await page.locator('.json-viewer-webgl-canvas').waitFor();
  await upload('fixture.glb', buildSyntheticGlb());
  await waitLoaded('glb');
  assert.equal(await page.locator('[data-rust-cad-canvas]').count(), 1);
  assert.equal(await shell.getAttribute('data-rust-cad-active'), 'true');
  assert.equal(await page.locator('[data-action="export-uxml"]').isDisabled(), true);
  assert.equal(await page.locator('[data-action="export-glb"]').isDisabled(), true);
  await page.locator('[data-rust-node-id="0"]').click();
  await page.waitForFunction(() => document.querySelector('.json-viewer-properties-panel').textContent.includes('P-101'));
  await action('see-through');
  await action('hide-selection');
  assert.match(await status.textContent(), /Hidden selected/);
  await action('show-all');
  assert.match(await status.textContent(), /Showing all Rust nodes/);
  await action('toggle-ortho');
  assert.match(await status.textContent(), /orthographic/);
  await action('view-top');
  await action('fit-selection');
  await action('export-snapshot');
  // A failed load must not leave a false-active Rust model.
  await upload('bad.glb', Buffer.from('broken'));
  await page.waitForFunction(() => document.querySelector('.json-viewer-status-text').textContent.startsWith('Rust CAD error:'));
  assert.equal(await page.locator('[data-rust-cad-canvas]').count(), 0);
  assert.equal(await shell.getAttribute('data-rust-cad-active'), null);
  await input.setInputFiles(['tests/uxml/e3d-forms.rvm', 'tests/uxml/e3d-forms.att'].map(f => path.join(root, f)));
  await waitLoaded('rvm');
  await page.locator('[data-rust-node-id]', { hasText: '/VALVE-12' }).first().click();
  await page.waitForFunction(() => document.querySelector('.json-viewer-properties-panel').textContent.includes('/CLASS-A/VALVE:100'));
  await upload('fixture.fbx', buildSyntheticFbx7500());
  await waitLoaded('fbx');
  // Switch away before asynchronous file read/worker response.
  await page.evaluate(() => {
    const input = document.querySelector('[data-rust-file-input]');
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(4096)], 'cancelled.glb'));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('[data-action="load-sample"]').click();
  });
  await page.waitForFunction(() => !document.querySelector('[data-rust-cad-canvas]') && !document.querySelector('.json-viewer-shell').dataset.rustCadActive);
  assert.equal(await page.locator('.json-viewer-webgl-canvas').count(), 1);
  await page.waitForTimeout(300);
  assert.doesNotMatch(await status.textContent(), /Rust CAD error|Rust \[/);
  if (process.argv.includes('--industrial')) {
    const measurements = [];
    for (const [format, fixture, triangles] of [
      ['glb', makeGlb({count:5000, cells:4}), 240000],
      ['rvm', makeRvm({count:5000}), 60000],
      ['fbx', makeFbx({count:5000, cells:4}), 240000],
    ]) {
      const start = performance.now();
      await upload('plant.' + format, fixture.bytes);
      const expected = `Rust [${format}]: ${fixture.expected.nodes} nodes, ${triangles} tris`;
      await page.waitForFunction(text => document.querySelector('.json-viewer-status-text').textContent.startsWith(text), expected, {timeout:120000});
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const elapsed = performance.now() - start;
      assert.equal(await page.locator('[data-rust-cad-canvas]').count(), 1);
      assert.equal(await shell.getAttribute('data-rust-cad-active'), 'true');
      measurements.push({format, nodes:fixture.expected.nodes, instanced_triangles:triangles, upload_to_status_and_two_frames_ms:elapsed});
      await action('load-sample');
      await page.waitForFunction(() => !document.querySelector('[data-rust-cad-canvas]') && !document.querySelector('.json-viewer-shell').dataset.rustCadActive);
      console.log('PASS industrial browser', JSON.stringify(measurements.at(-1)));
    }
    if (process.env.CAD_BROWSER_REPORT) writeFileSync(process.env.CAD_BROWSER_REPORT, JSON.stringify(measurements,null,2)+'\n');
  }
  assert.deepEqual(errors, []);
  console.log('PASS Rust browser: GLB, RVM+ATT, FBX, properties, visibility, Stage-only export isolation, invalid import and pending-load cancellation');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
