// Opens the app in Chromium and uses the UXML functions as a user would. args: checkout root, staged JSON (path inside
// the root), RVM (path inside the root), folder for pictures. THREE_PACKAGE_ROOT = an unpacked three@0.160.1
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright'), [root, staged, rvm, out] = process.argv.slice(-4), served = globalThis.servedFiles || new Map();
mkdirSync(out, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = createServer((request, response) => {
  const name = decodeURIComponent(request.url.split('?')[0]), file = path.join(root, name === '/' ? 'index.html' : name);
  if (!served.has(file) && !(existsSync(file) && statSync(file).isFile())) { response.writeHead(404); response.end(); return; }
  let body = served.get(file) ?? readFileSync(file);
  if (name.endsWith('viewer3d-json-tab-renderer.js')) body = String(body).replace('state.controller = createJsonViewerInteractionController', 'globalThis.jv = { state, handles }; state.controller = createJsonViewerInteractionController');
  response.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' }); response.end(body);
});
await new Promise((done) => server.listen(0, done));
const base = `http://localhost:${server.address().port}/`, browser = await chromium.launch();
let failed = 0; const check = (name, ok, detail = '') => { if (!ok) failed += 1; console.log(ok ? 'PASS' : 'FAIL', name, detail); };
async function open(query) {
  const context = await browser.newContext({ viewport: { width: 1500, height: 850 }, acceptDownloads: true }), page = await context.newPage(), errors = [];
  page.setDefaultTimeout(60000);
  page.on('pageerror', (error) => errors.push(String(error))); page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) errors.push(m.text()); });
  await context.route(/unpkg\.com\/three@0\.160\.1\//, (route) => route.fulfill({ path: path.join(process.env.THREE_PACKAGE_ROOT, route.request().url().split('three@0.160.1/')[1]), contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } }));
  await page.goto(base + query); await page.waitForFunction(() => window.jv);
  return { page, errors };
}
// Waits until the picture has stopped changing and the review is stored, however slow the machine is (at most 20 s).
const still = (page) => page.evaluate(async () => {
  const { state } = window.jv, wait = (ms) => new Promise((done) => setTimeout(done, ms)), painted = () => Promise.race([new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))), wait(1000)]);
  const now = () => [state.previewRenderer?.renderer?.info.render.frame, state.reviewKept?.queue]; let before;
  for (const end = performance.now() + 20000; performance.now() < end;) { before = now(); await before[1]; await painted(); await wait(250); await painted(); if (now().every((value, i) => value === before[i])) return; }
});
async function shown(page) {
  await page.waitForFunction(() => document.querySelector('.json-viewer-modal-dialog') || window.jv.state.previewRenderer?.rootGroup?.children.length || window.jv.state.validationErrors.length);
  const apply = page.locator('.json-viewer-modal-dialog button:has-text("Apply & Load")'); if (await apply.count()) await apply.first().click();
  await page.waitForFunction(() => window.jv.state.previewRenderer?.rootGroup?.children.length > 0);
  await still(page);
  return page.evaluate(() => ({ status: window.jv.state.statusText, shapes: window.jv.state.model.primitives.length, segments: window.jv.state.uxml?.segments.length, kind: window.jv.state.uxmlKind }));
}
const press = (page, action) => page.evaluate((a) => document.querySelector(`[data-action="${a}"]`).click(), action), status = (page) => page.evaluate(() => window.jv.state.statusText);
const save = async (page, action) => { const [file] = await Promise.all([page.waitForEvent('download'), press(page, action)]); return { name: file.suggestedFilename(), text: readFileSync(await file.path(), 'utf8') }; };

async function stagedCase() {
  const started = Date.now(), { page, errors } = await open(`?stageJson=${staged}`), first = await shown(page);
  check('the JSON tab opens first and the other two are gone', await page.evaluate(() => { const text = document.body.innerText; return text.includes('3D Plant Viewer') && !text.includes('3D RVM Viewer'); }));
  check('staged JSON is shown from its UXML', first.segments > 0 && first.kind === 'staged-json', `${first.status} (${Date.now() - started} ms with the dialog)`);
  const opening = await page.evaluate(() => { const { listed, list } = window.jv.handles.hierarchyList.treeView, shown = list.rows(); return { all: listed.length, shown: shown.length, deepest: Math.max(...shown.map((row) => row.depth)) }; });
  check('a large tree opens folded', opening.all > 1000 && opening.deepest === 1, JSON.stringify(opening)); // Its branches all stand right below the root.
  await press(page, 'show-uxml-route'); console.log('     ', await status(page)); await press(page, 'show-uxml-restraints'); const drawn = await status(page); check('restraints are drawn', /[1-9]\d* shown/.test(drawn), drawn);
  await still(page); await page.screenshot({ path: `${out}/staged-overlay.png` });
  const file = await save(page, 'export-uxml'), report = JSON.parse((await save(page, 'validate-uxml')).text); check('Save UXML and UXML QA download files', /\.uxml$/.test(file.name) && report.summary.connectedGroups > 0 && report.groupReview.summary.groups === report.summary.connectedGroups, `${file.name} ${(file.text.length / 1e6).toFixed(1)} MB, ${report.counts}`);
  await press(page, 'repair-uxml'); const dialog = page.locator('dialog.json-viewer-uxml-repair-dialog'); await dialog.waitFor();
  await dialog.locator('[data-repair-action="preview"]').click(); await still(page); console.log('     repair preview:', (await dialog.locator('[data-repair-result]').textContent()).slice(0, 160));
  await dialog.locator('[data-repair-action="select-overlaps"]').click(); await dialog.locator('[data-repair-action="preview"]').click(); await dialog.locator('[data-repair-action="apply"]').click(); await dialog.waitFor({ state: 'detached' });
  check('UXML Repair applies a choice', await page.evaluate(() => window.jv.state.uxmlRepair?.ids.length > 0), await status(page));
  await page.locator('input[type=file][accept^=".uxml"]').setInputFiles({ name: file.name, mimeType: 'application/xml', buffer: Buffer.from(file.text) });
  await page.waitForFunction(() => window.jv.state.uxmlKind === 'uxml'); const second = await shown(page);
  check('the saved file opens with the same shapes', second.shapes === first.shapes && second.segments === first.segments, second.status);
  check('no page errors, staged JSON', errors.length === 0, errors.slice(0, 3).join(' | '));
}
async function rvmCase() {
  const { page, errors } = await open(`?rvm=${rvm}`), first = await shown(page);
  check('RVM is shown with its own shapes and has a UXML', first.segments > 0 && first.kind === 'rvm', first.status);
  const tree = await page.evaluate(() => {
    const { leftPanel, hierarchyList, body } = window.jv.handles, sideways = [];
    let cut = 0, short = 0;
    for (const width of ['', '240px']) { // As it opens, and as narrow as the grip allows.
      body.style.setProperty('--json-left-width', width);
      for (const box of [leftPanel, hierarchyList]) sideways.push(box.scrollWidth - box.clientWidth);
      for (const row of hierarchyList.querySelectorAll('.json-viewer-tree-row')) {
        const edge = row.getBoundingClientRect(), name = row.querySelector('.json-viewer-tree-name');
        if (getComputedStyle(name).textOverflow === 'ellipsis' || [...name.getClientRects()].some((r) => r.right > edge.right + 1 || r.bottom > edge.bottom + 1)) cut += 1;
        if (name.querySelector('.json-viewer-tree-of')?.offsetParent === null && row.title.startsWith(name.textContent)) short += 1;
      }
    }
    body.style.removeProperty('--json-left-width');
    return { cut, short, sideways };
  });
  check('the tree shows whole names and does not scroll sideways', tree.cut === 0 && tree.short > 0 && tree.sideways.every((n) => n === 0), JSON.stringify(tree));
  const list = () => page.evaluate(() => { const tree = window.jv.handles.hierarchyList, { listed, list } = tree.treeView, box = tree.getBoundingClientRect(); return { all: listed.length, shown: list.rows().length, selected: window.jv.state.selectedKeys.size, selectedShown: [...tree.querySelectorAll('.is-selected')].some((row) => { const r = row.getBoundingClientRect(); return r.top >= box.top && r.bottom <= box.bottom; }) }; });
  await press(page, 'tree-fold-all'); const folded = await list(); await press(page, 'multi-select-all'); const ticked = await list();
  await press(page, 'search-open'); await page.locator('[data-jvs-query]').fill('ELBOW'); await page.locator('[data-result-action="fit"]').first().click(); const found = await list();
  await press(page, 'tree-unfold-all'); const unfolded = await list();
  check('folding hides rows, All still takes them, and Find unfolds to its row', folded.shown < folded.all && ticked.selected === ticked.all && found.selectedShown && found.shown > folded.shown && unfolded.shown === unfolded.all, JSON.stringify({ folded, ticked, found, unfolded }));
  await press(page, 'show-uxml-route'); console.log('     ', await status(page)); await still(page); await page.screenshot({ path: `${out}/rvm-route.png` });
  const cii = await save(page, 'export-cii-uxml'); check('UXML for CII saves the form with named ports', /-cii\.uxml$/.test(cii.name) && cii.text.startsWith('<UXML ') && cii.text.includes('piping-adapter/v1') && cii.text.includes('PIPE_END_1'), await status(page));
  const widths = () => page.evaluate(() => { const { model } = window.jv.state, mm = model.source.units === 'm' ? 1000 : 1; return [...new Set(model.primitives.filter(({ native, nativeParams }) => native.code === 8 || nativeParams.role === 'segment').map(({ nativeParams }) => Math.round(nativeParams.radius * 2 * mm * 10) / 10))].sort((a, b) => a - b).join(); }), wide = await widths();
  const file = await save(page, 'export-uxml'); await page.locator('input[type=file][accept^=".uxml"]').setInputFiles({ name: file.name, mimeType: 'application/xml', buffer: Buffer.from(file.text) });
  await page.waitForFunction(() => window.jv.state.uxmlKind === 'uxml'); const second = await shown(page); check('the UXML saved from the RVM opens', second.segments === first.segments, second.status); const drawn = await widths(); check('its pipes are drawn as wide as in the RVM', drawn === '114.3' && wide.split(',').includes(drawn), `${wide} | ${drawn}`);
  await page.locator('input[type=file][accept^=".uxml"]').setInputFiles({ name: 'broken.uxml', mimeType: 'application/xml', buffer: Buffer.from(file.text.slice(0, 900)) });
  await page.waitForFunction(() => window.jv.state.workerDiagnostics.some((d) => d.code === 'UXML_FILE_CUT_SHORT')); check('a broken file is refused with its reason', true);
  check('no page errors, RVM', errors.length === 0, errors.slice(0, 3).join(' | '));
}
// The attribute text of an RVM, and the tools for measuring, viewing and handing on. Uses the invented pair e3d-forms.rvm and .att.
async function toolsCase() {
  const { page, errors } = await open(''), near = (name) => readFileSync(new URL(`./${name}`, import.meta.url)), files = ['e3d-forms.rvm', 'e3d-forms.att'].map((name) => ({ name, mimeType: 'application/octet-stream', buffer: near(name) }));
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const input = page.locator('input[type=file][accept^=".rvm"]'), canvas = page.locator('.json-viewer-webgl-canvas'), inputText = page.locator('[data-clip-margin]');
  const look = () => page.evaluate(() => { const { uxml, model } = window.jv.state; return { supports: uxml?.supports.map((s) => s.restraint.kind).join(), valve: model?.hierarchy.nodes.find((n) => n.name === '/VALVE-12')?.kind, status: window.jv.state.statusText }; });
  const until = (words) => page.waitForFunction((w) => window.jv.state.statusText.includes(w), words), text = (selector) => page.locator(selector).innerText();
  await input.setInputFiles([files[1]]); await until('open its RVM first');
  await input.setInputFiles([files[0]]); await until('RVM StageModel generated'); await shown(page); const bare = await look();
  await input.setInputFiles([files[1]]); await until('Attributes on 10 of'); await shown(page); const added = await look();
  await input.setInputFiles(files); await until('Attributes on 10 of'); await shown(page); const both = await look();
  check('an attribute text gives an RVM its supports and types, with it or after it', bare.supports === '' && bare.valve !== 'VALV' && [added, both].every((r) => r.supports === 'GUIDE' && r.valve === 'VALV'), both.status);

  const select = (name) => page.locator('.json-viewer-tree-row', { hasText: name }).first().click(), key = (k) => page.keyboard.press(k);
  await select('/VALVE-12'); const properties = await text('.json-viewer-properties-panel');
  check('Properties show the attributes and the measured size', /CLASS-A\/VALVE:100/.test(properties) && /length E, N, U\s*E [\d.]+, N 230, U [\d.]+/.test(properties), properties.match(/length.*/)?.[0]);
  await page.locator('.json-viewer-tree-row', { hasText: 'FLANGE 1' }).first().click({ modifiers: ['Control'] }); const between = await text('.json-viewer-properties-panel');
  check('two selected items show the way between them', /Between the two selected items/i.test(between) && /clear gap E, N, U\s*E 0, N 3, U 0/.test(between), between.match(/centre to centre[\s\S]*gap.*/)?.[0].replace(/\s+/g, ' '));

  await canvas.hover(); const views = [];
  for (const k of ['7', '9', '1', '3', 'x']) { await key(k); views.push(await page.evaluate(() => { const { x, y } = window.jv.state.previewRenderer.camera.position, t = window.jv.state.previewRenderer.cameraControls.target; return `${Math.sign(Math.round((x - t.x) * 1e3))}${Math.sign(Math.round((y - t.y) * 1e3))}`; })); }
  check('keys turn the view to the corners and the top', views.join(' ') === '-11 11 -1-1 1-1 00', views.join(' '));
  await key('m'); const measuring = await page.evaluate(() => window.jv.state.measureActive); await key('Escape'); await key('?'); const list = await text('.json-viewer-shortcut-list'); await key('Escape');
  await page.locator('.json-viewer-tree-filter').pressSequentially('hmx'); const typed = await page.evaluate(() => window.jv.state.measureActive); await page.locator('.json-viewer-tree-filter').fill('');
  check('M measures, ? lists the keys, Esc closes, and typing is left alone', measuring && /Fit the selection/.test(list) && !(await page.locator('.json-viewer-shortcut-list').count()) && !typed);

  await select('/VALVE-12'); await press(page, 'view-front'); await press(page, 'fit-selection'); await still(page); const box = await canvas.boundingBox(), middle = [box.x + box.width / 2, box.y + box.height / 2];
  await press(page, 'tool-measure'); await page.mouse.click(...middle); await page.mouse.click(middle[0] + 6, middle[1] + 12); const readout = await text('.json-viewer-measure-readout'); await press(page, 'tool-select');
  check('Measure gives the distance and its parts', /Distance: [\d.]+ m .*E -?[\d.]+, N -?[\d.]+, U -?[\d.]+ \| in plan/.test(readout), readout);
  await press(page, 'clear-selection'); await page.mouse.click(...middle, { button: 'right' }); const menu = page.locator('.json-viewer-context-menu'), entries = await menu.innerText(); await menu.getByRole('menuitem', { name: 'Copy name' }).click(); await until('Copied');
  const copied = await page.evaluate(() => navigator.clipboard.readText()); await page.mouse.click(...middle, { button: 'right' }); await page.screenshot({ path: `${out}/tools-menu.png` }); await menu.getByRole('menuitem', { name: 'Show only this' }).click();
  const alone = await page.evaluate(() => window.jv.state.visibilityStats); await page.mouse.move(...middle); await page.mouse.down({ button: 'right' }); await page.mouse.move(middle[0] + 60, middle[1] + 20, { steps: 4 }); await page.mouse.up({ button: 'right' });
  check('a right-click opens the menu of the item, a right-drag does not', /Clear selection/.test(entries) && copied.length > 1 && alone.visible > 0 && alone.visible < alone.total && !(await menu.count()), `${copied} ${JSON.stringify(alone)}`);

  await press(page, 'show-all'); await press(page, 'clip-box-selection'); const width = () => page.evaluate(() => { const [a, b] = window.jv.state.previewRenderer.renderer.clippingPlanes; return Math.round((a.constant + b.constant) * 1000); }), tight = await width();
  await press(page, 'clip-margin-more'); await press(page, 'clip-margin-more'); const wide = await width(); await inputText.fill('-5000'); const least = await width(); await press(page, 'clip-clear');
  check('the clip box can be made larger and smaller, never inside out', wide - tight === 400 && least > 0 && least < tight, `${tight} ${wide} ${least}`);

  const colour = async (mode) => { await page.locator('.json-viewer-colorby-select').selectOption(mode); return (await text('.json-viewer-color-legend')).replace(/\s+/g, ' '); }, legends = [await colour('componentType'), await colour('size'), await colour('pipingClass'), await colour('designPressure')];
  check('an RVM is coloured by type, size and class', /Pipe \d+ Elbow 1 .*Valve 1/.test(legends[0]) && /DN 100 \d+/.test(legends[1]) && /CLASS-A 1/.test(legends[2]) && /No values yet.*unit/.test(legends[3]), legends.slice(0, 3).join(' | '));

  await colour('componentType'); const [saved] = await Promise.all([page.waitForEvent('download'), press(page, 'export-glb')]), bytes = readFileSync(await saved.path());
  const glb = await page.evaluate(async (data) => {
    const [{ GLTFLoader }, THREE] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('three')]), { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(data).buffer, ''), names = []; let meshes = 0;
    scene.updateMatrixWorld(true); scene.traverse((o) => { if (o.isMesh) meshes += 1; names.push(o.userData.name || o.name); });
    const box = new THREE.Box3().setFromObject(scene, true), size = box.getSize(new THREE.Vector3()), drawn = window.jv.state.previewRenderer.rootGroup.children.filter((o) => o.isMesh).length, own = new THREE.Box3().setFromObject(window.jv.state.previewRenderer.rootGroup, true).getSize(new THREE.Vector3());
    return { meshes, drawn, named: names.some((n) => /VALVE-12/.test(n)), off: Math.max(Math.abs(size.x - own.x), Math.abs(size.y - own.z), Math.abs(size.z - own.y)), corner: box.min.length() };
  }, [...bytes]);
  check('the GLB opens with every part, its names and its size in metres, Y up', saved.suggestedFilename() === 'e3d-forms.glb' && glb.meshes === glb.drawn && glb.named && glb.off < 1e-3 && glb.corner < 10, JSON.stringify(glb));
  check('no page errors, tools', errors.length === 0, errors.slice(0, 3).join(' | '));
}
// Small trees that show every choice of the repair dialog.
async function repairCase() {
  const { page, errors } = await open(''); page.setDefaultTimeout(15000);
  const dialog = page.locator('dialog.json-viewer-uxml-repair-dialog'), p = (x, y, z = 0) => ({ x, y, z }), button = (name) => dialog.getByRole('button', { name });
  const part = (type, name, a, b, extra = {}) => ({ type, name, attributes: { TYPE: type, APOS: a, LPOS: b, ...extra } }), branch = (name, attributes, children) => ({ type: 'BRANCH', name, attributes, children });
  const load = async (tree, name) => { await page.locator('input[type=file][accept^=".uxml"]').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(tree)) }); await page.waitForFunction((n) => window.jv.state.sourceFileName === n && window.jv.state.model?.source?.fileName === n, name); };
  const doc = () => page.evaluate(() => { const d = window.jv.state.uxml; return d && { points: d.anchors.length, segments: d.segments.length, groups: d.header.connectivity.connectedGroups, repairs: d.header.topologyRepair?.actions?.length || 0 }; });
  const repair = async () => { await press(page, 'repair-uxml'); await dialog.waitFor(); }, result = async () => { await button('Preview selected repairs').click(); return dialog.locator('[data-repair-result]').innerText(); }, box = (kind) => dialog.locator(`input[data-repair-id^="${kind}:"]`), apply = async () => { await button('Apply repairs').click(); await dialog.waitFor({ state: 'detached' }); };

  await load([branch('/IN/B1', {}, [part('PIPE', 'A', p(0, 0), p(100, 0), { SOURCE_FORMAT: 'INPUTXML_DIRECT_MANAGED_STAGE' })])], 'inputxml.json');
  check('staged JSON made from InputXML is shown without a UXML', await page.evaluate(() => window.jv.state.model.primitives.length > 0 && !window.jv.state.uxml && window.jv.state.uxmlNotes[0].code === 'UXML_NOT_MADE') && await page.locator('[data-action="export-uxml"]').isDisabled());

  await load([branch('/A/B1', { HPOS: p(0, 0), TPOS: p(100, 0), TREF: '/B/B1' }, [part('PIPE', 'A', p(0, 0), p(100, 0))]), branch('/B/B1', { HPOS: p(100, 0), TPOS: p(200, 0), HREF: '/A/B1' }, [part('PIPE', 'AUTO', p(100, 0), p(200, 0), { AUTO_GENERATED_PIPE: 'true' }), part('INST', 'I1', p(100, 0), p(200, 0), { REF: '=native1', OWNER: '/B/B1', ABORE: '100mm', LBORE: '100mm' })])], 'joined.json');
  const joined = await doc(); check('a stated join is applied and a pipe through an instrument is dropped', joined.points === 3 && joined.segments === 2 && joined.groups === 1, JSON.stringify(joined));

  const gapTree = (gap) => [branch('/GAP/B1', {}, [part('PIPE', 'P1', p(0, 0), p(100, 0)), part('PIPE', 'P2', p(100 + gap, 0), p(200, 0))])], tolerance = dialog.locator('[data-repair-tolerance]');
  await load(gapTree(7), 'seven.json'); const open7 = await doc(), report = JSON.parse((await save(page, 'validate-uxml')).text);
  await repair(); const limits = [await tolerance.inputValue(), await tolerance.getAttribute('max'), await box('gap').isChecked(), await box('gap').isDisabled()];
  await tolerance.fill('5'); await button('Refresh candidates').click(); limits.push(await box('gap').isDisabled()); await tolerance.fill('7.01'); await button('Refresh candidates').click(); limits.push(/0–7 mm/.test(await dialog.locator('[data-repair-result]').innerText()));
  await tolerance.fill('7'); await button('Refresh candidates').click(); await box('gap').check(); const preview = await result(); await apply(); const closed7 = await doc();
  check('a 7 mm gap is reported, left open, and closed only by choice', open7.groups === 2 && report.nearUnjoinedEndpointPairs[0].gapMm === 7 && limits.join() === '7,7,false,false,true,true' && /2 → 1/.test(preview) && closed7.groups === 1 && closed7.points === 3, `${limits.join()} groups ${open7.groups} → ${closed7.groups}`);
  await repair(); await button('Refresh candidates').focus(); await page.keyboard.press('m'); check('keys do nothing behind an open dialog', !(await page.evaluate(() => window.jv.state.measureActive)));
  await button('Use original UXML').click(); check('the original UXML can be restored', JSON.stringify(await doc()) === JSON.stringify(open7));

  const support = (name, at, extra) => ({ type: 'SUPPORT', name, attributes: { TYPE: 'SUPPORT', POS: at, OWNER: '/SUP/B1', ...extra } });
  await load([branch('/SUP/B1', {}, [part('PIPE', 'Host', p(0, 0), p(1000, 0)), support('PS1', p(250, 0.3), { SUPPORT_KIND: 'ANCHOR', REF: '=PS1' }), support('PS1/SREF', p(250.0002, 0.3), { NAME: '/PS1/SREF', REF: '=SREF' }), support('PS2', p(750, 0.4), { SUPPORT_KIND: 'REST', REF: '=PS2' })])], 'supports.json');
  await repair(); const before = [await dialog.locator('input[data-repair-id^="support:"]:checked').count(), await dialog.locator('input[data-repair-id^="reference:"]:disabled').count()];
  await dialog.locator('[data-support-recovery-tolerance]').fill('0.6'); await button('Refresh candidates').click(); before.push(/0–0.5/.test(await dialog.locator('[data-repair-result]').innerText())); await dialog.locator('[data-support-recovery-tolerance]').fill('0.5'); await button('Refresh candidates').click();
  await dialog.locator('[data-repair-action="select-supportLocations"]').click(); const moved = await result(); await apply(); const placed = await doc();
  check('supports beside the pipe are attached only by choice, at most 0.5 mm away', before.join() === '0,1,true' && /unhosted support rows: 3 → 1/.test(moved) && placed.segments === 3, `${before.join()} ${JSON.stringify(placed)}`);

  const junction = (end) => [branch('/TH/B1', {}, [part('TEE', 'T', p(100, 100), p(200, 0), { POS: p(100, 0), REF: '=T1', ARRI: '3', LEAV: '2' })]), branch('/TR/B1', { HPOS: p(0, 0), HREF: '=T1' }, [part('PIPE', 'TP', p(0, 0), p(-100, 0))]), branch('/OH/B1', {}, [part('PIPE', 'L', p(500, 0), p(600, 0)), part('OLET', 'O', p(600, 0), p(600, 0), { POS: p(600, 0), REF: '=O1' }), part('PIPE', 'R', p(600, 0), p(700, 0))]), branch('/OR/B1', { HPOS: p(600, 100), HREF: '=O1' }, [part('PIPE', 'OP', p(600, 100), end)])];
  await load(junction(p(600, 200)), 'junctions.json'); const both = await doc(); await repair(); const state = [await box('tee-port').isChecked(), await box('tee-port').isDisabled(), await box('olet-junction').isChecked(), await box('olet-junction').isDisabled()]; await button('Cancel').click();
  check('tee and olet legs the source states are applied and shown as such', both.groups === 2 && both.repairs === 2 && state.every(Boolean), JSON.stringify(both));

  await load([...junction(p(620, 200)), branch('/BOUND/B1', { HPOS: p(900, 0), TPOS: p(1000, 0), TREF: '/OUTSIDE/B1' }, [part('PIPE', 'BOUND', p(900, 0), p(1000, 0))])], 'review.json'); const kept = await doc();
  await repair(); const blocked = [await box('olet-junction').isChecked(), await box('olet-junction').isDisabled()]; await button('Review selected topology').click(); const review = page.getByRole('dialog', { name: 'UXML connected group review' }); await review.waitFor();
  const summary = await review.locator('[data-group-review-summary]').innerText(), paths = await review.locator('svg path[data-review-group]').count(); await review.getByRole('button', { name: 'Blocked junctions', exact: true }).click(); await review.locator('[data-group-review-action="junction"]').first().click(); const details = await review.locator('[data-group-review-details]').innerText();
  await review.getByRole('button', { name: 'Close review' }).click(); await button('Cancel').click();
  check('the group review shows groups and the blocked olet, and changes nothing', blocked.join() === 'false,true' && /4 groups.*1 source boundary supported.*1 blocked junctions/.test(summary) && paths === 4 && /BLOCKED/.test(details) && JSON.stringify(await doc()) === JSON.stringify(kept), summary);
  check('no page errors, repair dialog', errors.length === 0, errors.slice(0, 3).join(' | '));
}
// Saved views, tags and their comments: kept over a reload, handed on as a file, and written as a report.
async function reviewCase() {
  const { page, errors } = await open(`?rvm=${rvm}`), box = await (await shown(page), page.setDefaultTimeout(12000), page.locator('.json-viewer-webgl-canvas')).boundingBox(), item = page.locator('.json-viewer-review-item');
  const now = (p = page) => p.evaluate(() => { const { state } = window.jv, { yaw, pitch, radius, target } = state.previewRenderer.cameraControls; return { camera: [yaw, pitch, radius, ...target.toArray()].map((n) => +n.toFixed(3)), hidden: [...state.visibility.hiddenKeys], clip: [state.clip.mode, state.clip.box?.map(Math.round)], color: state.colorBy, mode: state.projectionMode, explode: state.previewRenderer.explodeFactor || 0, selected: [...state.selectedKeys] }; });
  const items = (p = page) => p.evaluate(() => window.jv.state.reviewItems.map(({ no, kind, text, severity, image, comments, ref, refName, view }) => ({ no, kind, text, severity, picture: image.length, comments: comments.map((c) => [c.by, c.status, c.text].join('/')), part: Boolean(ref) && refName, view: Boolean(view) })));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), until = (words, p = page) => p.waitForFunction((w) => window.jv.state.statusText.includes(w), words), row = (n) => page.locator('.json-viewer-tree-row').nth(n), colour = page.locator('.json-viewer-colorby-select');
  await row(9).click(); await press(page, 'hide-selection'); await row(7).click(); await press(page, 'clip-box-selection'); await press(page, 'clip-margin-more'); await colour.selectOption('componentType'); await press(page, 'view-ne'); await press(page, 'toggle-ortho'); await page.evaluate(() => { const slider = window.jv.handles.explodeSlider; slider.value = 40; slider.dispatchEvent(new Event('input', { bubbles: true })); });
  const set = await now(); await press(page, 'review-save-view'); await page.keyboard.type('Room for the handwheel'); await page.keyboard.press('Enter');
  await press(page, 'show-all'); await press(page, 'clip-clear'); await colour.selectOption('default'); await press(page, 'toggle-ortho'); await press(page, 'explode-reset'); await press(page, 'clear-selection'); await press(page, 'view-iso'); await press(page, 'fit');
  const plain = await now(); await page.mouse.move(box.x + 5, box.y + 5); await page.keyboard.press('k'); await until('Saved view 2'); await page.keyboard.press('Escape'); await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press(','); await until('Item 1: Room for the handwheel'); const first = await now(); await page.keyboard.press('.'); await until('Item 2'); const second = await now();
  check('a saved view brings back camera, hidden parts, clipping, colours and explode', same(first, set) && same(second, plain) && set.hidden.length > 0 && set.clip[0] === 'box' && set.explode > 0, JSON.stringify(same(first, set) ? {} : { set, first }));

  await press(page, 'tag-create'); await row(1).click(); const at = await page.evaluate(() => { const { previewRenderer: preview } = window.jv.state, mesh = preview.rootGroup.children.find((o) => o.isMesh), point = mesh.geometry.boundingBox || (mesh.geometry.computeBoundingBox(), mesh.geometry.boundingBox), middle = point.getCenter(preview.cameraControls.target.clone()); mesh.updateMatrixWorld(); middle.applyMatrix4(mesh.matrixWorld).project(preview.camera); return [(middle.x + 1) / 2, (1 - middle.y) / 2]; });
  const canvas = await page.locator('.json-viewer-webgl-canvas').boundingBox(); await page.mouse.click(canvas.x + at[0] * canvas.width, canvas.y + at[1] * canvas.height); await until('label shall stand'); await page.mouse.click(canvas.x + canvas.width * 0.7, canvas.y + canvas.height * 0.25); await until('write its text');
  await page.keyboard.type('Drain is missing'); await page.locator('[data-tag-draft-severity]').selectOption('high'); await page.locator('[data-tag-draft-form] button[type=submit]').click(); await until('Saved tag 3');
  await page.locator('[data-review-author]').fill('Reviewer A'); await page.locator('[data-review-status]').selectOption('active'); await page.locator('[data-review-comment]').fill('Add a DN 20 drain\n<b>low point</b>'); await page.locator('[data-review-comment-form] button[type=submit]').click(); const made = await items();
  check('a tag keeps its part, picture, status and comments', made.length === 3 && made[2].part && made[2].severity === 'high' && made.every((i) => i.view && i.picture > 5000) && same(made[2].comments, ['Reviewer A/active/', 'Reviewer A//Add a DN 20 drain\n<b>low point</b>']) && await page.locator('.json-viewer-review-history b').count() === 0, JSON.stringify(made.at(-1)));
  await still(page); await page.screenshot({ path: `${out}/review-panel.png` });
  await item.nth(1).locator('[data-review-go]').click(); await page.locator('[data-action="review-delete"]').click(); const less = (await items()).length; await press(page, 'undo'); await still(page);
  check('a deleted item comes back with Undo', less === 2 && (await items()).length === 3);

  await page.reload(); await page.waitForFunction(() => window.jv); await shown(page); await page.waitForFunction(() => window.jv.state.reviewKept.ready); const back = await items();
  check('after a reload the same file has its review again', same(back, made), `${back.length} items`);
  await page.locator('[data-panel="review"]').click(); await page.locator('[data-review-filter]').selectOption('active'); check('the list shows one status', await item.count() === 1); await page.locator('[data-review-filter]').selectOption('all');
  const [file, report] = [await save(page, 'review-export'), await save(page, 'review-report')];

  const other = await open(''), send = (name, text) => ({ name, mimeType: 'application/json', buffer: Buffer.from(text) }), rvmFile = { name: path.basename(rvm), mimeType: 'application/octet-stream', buffer: readFileSync(path.join(root, rvm)) }, choose = other.page.locator('input[type=file][accept^=".uxml"]');
  await choose.setInputFiles(send(file.name, file.text)); await until('open its model first', other.page); await other.page.locator('input[type=file][accept^=".rvm"]').setInputFiles([rvmFile]); await shown(other.page);
  await choose.setInputFiles(send(file.name, file.text)); await until('3 added, 0 updated', other.page); await press(other.page, 'review-next'); const there = await now(other.page);
  await other.page.locator('.json-viewer-review-item').nth(2).locator('[data-review-go]').click(); await other.page.locator('[data-review-author]').fill('Reviewer B'); await other.page.locator('[data-review-status]').selectOption('resolved'); const answer = await save(other.page, 'review-export');
  await page.locator('[data-review-go]').nth(2).click(); await page.locator('[data-review-comment]').fill('Still open here'); await page.locator('[data-review-comment-form] button[type=submit]').click(); await page.locator('input[type=file][accept=".json,application/json"]').setInputFiles(send(answer.name, answer.text)); await until('0 added, 1 updated'); const both = await items();
  check('a review file goes to someone else and back, with the comments of both', same(there, set) && same(both[2].comments, ['Reviewer A/active/', 'Reviewer A//Add a DN 20 drain\n<b>low point</b>', 'Reviewer B/resolved/', 'Reviewer A//Still open here']), JSON.stringify(both[2].comments));

  const paper = await page.context().newPage(); let asked = 0; paper.on('request', (request) => { if (/^https?:/.test(request.url())) asked += 1; }); await paper.setContent(report.text); const seen = await paper.evaluate(() => ({ pictures: [...document.images].filter((i) => i.naturalWidth > 300).length, bold: document.querySelectorAll('li b').length, text: document.body.innerText }));
  await paper.setViewportSize({ width: 1000, height: 1300 }); await paper.screenshot({ path: `${out}/review-report.png` }); await paper.close();
  check('the report shows every item with its picture and loads nothing', /-review\.html$/.test(report.name) && seen.pictures === 3 && seen.bold === 0 && asked === 0 && /Drain is missing/.test(seen.text) && /<b>low point<\/b>/.test(seen.text) && /3 items, 3 open/.test(seen.text), seen.text.slice(0, 160).replace(/\s+/g, ' '));

  errors.push(...other.errors); check('no page errors, review', errors.length === 0, errors.slice(0, 3).join(' | '));
}
// Where a review is kept: per file content, over two windows, for the next revision, and when the browser keeps nothing.
async function keptCase() {
  const first = await open(`?rvm=${rvm}`), { page, errors } = first; await shown(page); const uxml = (await save(page, 'export-uxml')).text; page.setDefaultTimeout(12000);
  const load = async (p, text) => { const before = await p.evaluate(() => window.jv.state.model); await p.locator('input[type=file][accept^=".uxml"]').setInputFiles({ name: 'plant.uxml', mimeType: 'application/xml', buffer: Buffer.from(text) }); await p.waitForFunction(() => window.jv.state.sourceFileName === 'plant.uxml' && (window.jv.state.reviewKept.ready || window.jv.state.reviewKept.problem)); return before; };
  const name = async (p, text) => { await press(p, 'review-save-view'); await p.keyboard.type(text); await p.keyboard.press('Enter'); await still(p); }, texts = (p) => p.evaluate(() => window.jv.state.reviewItems.map((item) => `${item.no} ${item.text}`).join()), panel = (p) => p.locator('.json-viewer-review-panel').innerText();
  await load(page, uxml); await page.locator('.json-viewer-tree-row').nth(5).click(); await press(page, 'hide-selection'); const hidden = await page.evaluate(() => window.jv.state.model.hierarchy.nodes.find((n) => window.jv.state.visibility.hiddenKeys.has(`node:${n.id}`))?.name); await name(page, 'From window 1');
  const two = await page.context().newPage(); await two.goto(base); await two.waitForFunction(() => window.jv); await load(two, uxml); const seen = await texts(two); await name(page, 'Also window 1'); await name(two, 'From window 2'); const merged = await texts(two);
  // The panel is drawn anew right after a space, as when a save comes back at that moment.
  await two.locator('[data-review-title]').fill(''); await two.keyboard.type('From '); await two.evaluate(async () => (await import('/stage/ui/JsonViewerReviewPanel.js')).renderReviewPanel(document.querySelector('.json-viewer-review-panel'), window.jv.state)); await two.keyboard.type('window 2'); await two.keyboard.press('Enter'); await still(two);
  check('a space typed just before the panel is drawn anew stays', await texts(two) === merged, await texts(two));
  check('two windows on one file keep the items of both', seen === '1 From window 1' && merged === '1 From window 1,2 Also window 1,3 From window 2' && await two.locator('.json-viewer-review-item').count() === 3, merged);
  await press(two, 'undo'); await still(two); const undone = await texts(two); await press(two, 'redo'); await still(two); check('undo does not take away what the other window added', undone.includes('Also window 1') && !undone.includes('window 2'), undone);

  const next = uxml.replace('</', '<!-- next revision --></'); await load(page, next); const empty = await texts(page); await page.locator('[data-panel="review"]').click(); const offer = await panel(page); await press(page, 'review-earlier'); const brought = await texts(page); await page.locator('[data-review-go]').first().click();
  const again = await page.evaluate(() => window.jv.state.model.hierarchy.nodes.find((n) => window.jv.state.visibility.hiddenKeys.has(`node:${n.id}`))?.name); check('the next revision offers the review of the one before', empty === '' && /Review of an earlier plant\.uxml/.test(offer) && brought === merged && again === hidden && Boolean(hidden), `${hidden} ${brought}`);

  const none = await (await browser.newContext()).newPage(); await none.addInitScript(() => Object.defineProperty(window, 'indexedDB', { value: undefined })); await none.context().route(/unpkg\.com\/three@0\.160\.1\//, (route) => route.fulfill({ path: path.join(process.env.THREE_PACKAGE_ROOT, route.request().url().split('three@0.160.1/')[1]), contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } }));
  await none.goto(base); await none.waitForFunction(() => window.jv); await load(none, uxml); await name(none, 'Not kept'); check('a browser that keeps nothing says so', /does not keep the review/.test(await panel(none)) && await texts(none) === '1 Not kept', (await panel(none)).split('\n')[2]);
  const handed = await save(two, 'review-export'); await none.evaluate(({ uxml, review }) => { const files = new DataTransfer(); files.items.add(new File([review], 'plant.review.json')); files.items.add(new File([uxml], 'dropped.uxml')); window.jv.handles.shell.dispatchEvent(new DragEvent('drop', { dataTransfer: files, bubbles: true })); }, { uxml, review: handed.text });
  await none.waitForFunction(() => window.jv.state.reviewItems.length === 3 && window.jv.state.sourceFileName === 'dropped.uxml'); check('a model and its review file can be dropped together', await texts(none) === merged, await status(none));
  // What was kept before the viewer got its name: the same records in a database of the former name, and the name under the comments.
  const records = await page.evaluate(() => new Promise((done) => { indexedDB.open('plant-viewer-reviews').onsuccess = (event) => { event.target.result.transaction('reviews').objectStore('reviews').getAll().onsuccess = (found) => done(found.target.result); }; })), former = await open(''), p = former.page; p.setDefaultTimeout(12000);
  await p.evaluate((rows) => new Promise((done) => { localStorage.setItem('3dv.reviewAuthor', 'A. Former'); const request = indexedDB.open('3dv-reviews', 1); request.onupgradeneeded = () => { const store = request.result.createObjectStore('reviews', { keyPath: 'hash' }); store.createIndex('fileName', 'fileName'); for (const row of rows) store.put(row); }; request.onsuccess = () => { request.result.close(); done(); }; }), records);
  await load(p, uxml); const moved = await texts(p), author = await p.evaluate(async () => (await import('/stage/ui/JsonViewerReviewSession.js')).storedReviewAuthor()), names = await p.evaluate(async () => (await indexedDB.databases()).map((one) => one.name).sort().join()); check('reviews and the name kept before the viewer was renamed are still there', moved === merged && author === 'A. Former' && names === '3dv-reviews,plant-viewer-reviews' && former.errors.length === 0, `${moved} | ${author} | ${names}`);
  check('without a former database none is made', await page.evaluate(async () => (await indexedDB.databases()).map((one) => one.name).join()) === 'plant-viewer-reviews');
  check('no page errors, kept reviews', errors.length === 0, errors.slice(0, 3).join(' | '));
}
// Tags and views as Navisworks XML: a file shaped like one from Navisworks (invented) comes in, and ours goes out and comes back.
async function navisCase() {
  const { page, errors } = await open(`?rvm=${rvm}`); await shown(page); page.setDefaultTimeout(12000); const xmlInput = (p) => p.locator('input[type=file][accept^=".xml"]'), send = (p, name, text) => xmlInput(p).setInputFiles({ name, mimeType: 'text/xml', buffer: Buffer.from(text) }), until = (words, p = page) => p.waitForFunction((w) => window.jv.state.statusText.includes(w), words);
  const check1 = (p, text) => p.evaluate(async (t) => (await import('/stage/review/NavisSchema.js')).navisSchemaDifferences(new DOMParser().parseFromString(t, 'application/xml')), text), items = (p = page) => p.evaluate(() => window.jv.state.reviewItems.map(({ no, kind, text, by, at, severity, anchor, labelPoint, refName, view, comments, image }) => ({ no, kind, text, by, at, severity, anchor, labelPoint, refName, view, picture: image.length, comments: comments.map((c) => [c.by, c.status, c.text].join('/')) })));
  const part = await page.evaluate(async () => { const { state } = window.jv, { stageRefBox } = await import('/stage/render/StagePreviewExtents.js'), node = state.model.hierarchy.nodes.find((n) => n.name.startsWith('VALVE 1')); return { name: node.name, box: stageRefBox(state.previewRenderer, state.model, { type: 'node', id: node.id }) }; });
  const [x, y, z] = [0, 1, 2].map((i) => (part.box[i] + part.box[i + 3]) / 2), pos = (name, p) => `<${name}><pos3f x="${p[0]}" y="${p[1]}" z="${p[2]}"/></${name}>`, date = '<createddate><date year="2025" month="3" day="4" hour="5" minute="6" second="7"/></createddate>';
  // The eye stands 3 m south of the valve, so it looks north: a quarter turn about E.
  const seen = (name, guid, rest, camera = 'projection="persp" height="0.785398"') => `<view name="${name}" guid="${guid}"><viewpoint tool="none" render="shaded" lighting="headlight" focal="7.5" linear="18.9" angular="0.785"><camera ${camera} near="0.1" far="100" aspect="1.88">${pos('position', [x, y - 3, z])}<rotation><quaternion a="0.7071067812" b="0" c="0" d="0.7071067812"/></rotation></camera></viewpoint>${rest}</view>`;
  const comment = (id, status, text) => `<comment id="${id}" status="${status}"><user>checker</user><body>${text}</body>${date}</comment>`, red = '<colour red="1" green="0" blue="0"/>', mark = (id, p) => `<rltag thickness="3" pattern="65535" id="${id}" commentid="${id}">${red}<pos1><pos2f x="0" y="0"/></pos1><pos2><pos2f x="0" y="0"/></pos2>${pos('pos3d', p)}<bounds><box3f>${pos('min', part.box.slice(0, 3))}${pos('max', part.box.slice(3))}</box3f></bounds></rltag>`;
  const planes = '<range><box3f><min><pos3f x="1" y="1" z="1"/></min><max><pos3f x="0" y="0" z="0"/></max></box3f></range><clipplanes/>', clip = `<clipplaneset linked="0" current="0" mode="box" enabled="1">${planes}<box><box3f>${pos('min', part.box.slice(0, 3))}${pos('max', part.box.slice(3))}</box3f></box></clipplaneset>`;
  const file = `<?xml version="1.0" encoding="UTF-8" ?>\n<exchange xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="nw-exchange-12.0.xsd" units="m" filename="invented.nwd" filepath="C:\\x"><viewpoints>${seen('Tag View 1', '11111111-2222-4333-8444-555555555555', `<comments>${comment(1, 'new', 'Turn the handwheel')}${comment(2, 'active', 'Agreed on site')}</comments><redlines>${mark(1, [x, y, z])}<rlcloud thickness="3">${red}<points/></rlcloud></redlines>`)}<viewfolder name="Area 1">${seen('Overview', '66666666-2222-4333-8444-555555555555', clip, 'projection="ortho" height="2"')}</viewfolder></viewpoints></exchange>`;
  await page.locator('[data-panel="review"]').click(); await page.getByRole('button', { name: 'Import Navisworks XML' }).waitFor(); await send(page, 'invented.xml', file); await until('2 added'); const said = await status(page), [tag, view] = await items();
  check('a Navisworks file comes in: folders, all comments, part, time, camera and clip box', /follows the Navisworks schema/.test(said) && /1 drawing not shown/.test(said) && tag.kind === 'tag' && tag.severity === 'info' && tag.refName === part.name && tag.by === 'checker' && new Date(tag.at).getHours() === 5 && tag.comments.join() === 'checker//Agreed on site,/active/' && Math.abs(tag.view.camera.radius - 3) < 1e-6 && Math.abs(tag.view.camera.yaw + Math.PI / 2) < 1e-6
    && tag.labelPoint.x > x + 0.1 && tag.labelPoint.z > z + 0.1 && view.kind === 'view' && view.text === 'Overview' && view.view.projection === 'orthographic' && Math.abs(view.view.camera.radius * 2 * Math.tan(Math.PI / 8) - 2) < 1e-6 && view.view.clip.mode === 'box', `${said} ${JSON.stringify([tag.refName, tag.comments, tag.labelPoint])}`);
  await page.locator('[data-review-go]').first().click(); await until('Item 1'); await still(page); await page.screenshot({ path: `${out}/navis-import.png` }); const [shot] = await items(), middle = await page.evaluate(() => { const { previewRenderer: p, reviewItems } = window.jv.state, a = reviewItems[0].anchor, v = p.cameraControls.target.clone().set(a.x, a.y, a.z).project(p.camera); return [v.x, v.y]; });
  check('its view is shown with the point in the middle, and gets a picture', shot.picture > 5000 && middle.every((n) => Math.abs(n) < 1e-3), middle.join());

  await page.locator('[data-review-severity]').selectOption('high'); await page.locator('[data-review-status]').selectOption('approved'); await press(page, 'clear-selection'); await press(page, 'view-top'); await press(page, 'clip-plane'); await press(page, 'review-save-view'); await page.keyboard.type('Cut "A" & <B>'); await page.keyboard.press('Enter'); const mine = await items(), ours = await save(page, 'tag-export'), differences = await check1(page, ours.text);
  check('our file follows the schema and has the marks where Navisworks puts them', differences.length === 0 && /-navisworks\.xml$/.test(ours.name) && /follows the Navisworks schema/.test(await status(page)) && /<pos1><pos2f x="-?0\.0000000000" y="-?0\.0000000000"\/>/.test(ours.text) && (ours.text.match(/enabled="1"/g) || []).length === 2 && ours.text.includes(`filename="${path.basename(rvm)}"`), `${await status(page)} ${differences.slice(0, 3).join(' | ')}`);
  const spoiled = ours.text.replace('<rltag ', '<rltag tagid="1" ').replace(/(<pos3d>.*?<\/pos3d>)(<bounds>.*?<\/bounds>)/, '$2$1').replace('status="approved"', 'status="done"'); check('differences from the schema are found', (await check1(page, spoiled)).length === 3, (await check1(page, spoiled)).join(' | '));

  const two = await open(`?rvm=${rvm}`); await shown(two.page); await send(two.page, ours.name, ours.text); await until('3 added', two.page); const there = await items(two.page), close = (a, b) => JSON.stringify(a, (k, v) => (typeof v === 'number' ? +v.toFixed(5) + 0 : v)) === JSON.stringify(b, (k, v) => (typeof v === 'number' ? +v.toFixed(5) + 0 : v));
  check('our file comes back with camera, clip, severity, part, status and comments', there.every((item, i) => item.text === mine[i].text && item.severity === mine[i].severity && item.refName === mine[i].refName && close(item.view.camera, mine[i].view.camera) && item.view.projection === mine[i].view.projection && close(item.anchor, mine[i].anchor) && close(item.labelPoint, mine[i].labelPoint) && (item.view.clip.mode !== 'off') === (mine[i].view.clip.mode !== 'off')) && there[0].comments.join() === 'checker//Agreed on site,/approved/', JSON.stringify(there[0].comments));
  await send(page, 'again.xml', ours.text.replace(/status="approved"/g, 'status="resolved"')); await until('0 added, 1 updated'); await send(page, 'wrong.xml', '<exchange><optionset/></exchange>'); await until('holds no viewpoints'); await send(page, 'wrong.xml', '<exchange'); await until('not readable XML');
  const old = '<exchange units="m"><viewpoints><view name="Tag View 1" guid="99999999-2222-4333-8444-555555555555"><viewpoint><camera><position><pos3f x="0" y="0" z="0"/></position></camera></viewpoint><comments><comment id="1" status="new"><user>PCF_GLB_Viewer_Conv</user><body>From before</body></comment></comments><redlines><rltag id="1" commentid="1" tagid="tag-9" severity="high" labelpoint="1 2 3"><bounds/><pos3d><pos3f x="0.5" y="0" z="1"/></pos3d></rltag></redlines></view></viewpoints></exchange>'; await send(page, 'old.xml', old); await until('1 added'); const last = (await items()).at(-1);
  check('a file from the version before still opens', last.text === 'From before' && last.severity === 'high' && last.labelPoint.y === 2 && last.by === '' && /differences from the Navisworks schema/.test(await status(page)), await status(page));
  errors.push(...two.errors); check('no page errors, Navisworks', errors.length === 0, errors.slice(0, 3).join(' | '));
}
// See-through surroundings, and the lists of parts, supports and lines as CSV.
async function listsCase() {
  const { page, errors } = await open(`?rvm=${rvm}`); await shown(page); page.setDefaultTimeout(12000);
  const drawn = () => page.evaluate(() => { const { rootGroup } = window.jv.state.previewRenderer, all = rootGroup.children; return { faint: all.filter((o) => o.userData.seeThrough && o.visible && o.material.transparent && o.material.opacity < 0.5).length, solid: all.filter((o) => o.visible && !o.userData.seeThrough && !o.material.transparent).length, all: all.length }; });
  const until = (words) => page.waitForFunction((w) => window.jv.state.statusText.includes(w), words), row = (name) => page.locator('.json-viewer-tree-row', { hasText: name }), lit = () => page.locator('[data-action="see-through"]').evaluate((button) => button.classList.contains('is-active'));
  await press(page, 'clear-selection'); await press(page, 'see-through'); check('see-through asks for a selection first', /select the parts/.test(await status(page)) && (await drawn()).faint === 0, await status(page));
  await row('VALVE 1').click(); await page.keyboard.press('t'); await until('everything but 1 item'); const on = await drawn();
  check('what is not selected is drawn see-through', on.solid === 3 && on.faint === on.all - 3 && await lit(), JSON.stringify(on));

  // A click on a see-through part that has the valve behind it reaches the valve. Looking along the pipe, the pipe stands in front.
  await press(page, 'view-front'); await press(page, 'fit'); await press(page, 'clear-selection'); await still(page);
  const spot = await page.evaluate(async () => { const { state } = window.jv, { stageRefBox } = await import('/stage/render/StagePreviewExtents.js'), p = state.previewRenderer, node = state.model.hierarchy.nodes.find((n) => n.name.startsWith('VALVE 1')), b = stageRefBox(p, state.model, { type: 'node', id: node.id }), v = p.cameraControls.target.clone().set((b[0] + b[3]) / 2, b[1], 1.0).project(p.camera), c = p.renderer.domElement.getBoundingClientRect(); return { x: c.left + ((v.x + 1) / 2) * c.width, y: c.top + ((1 - v.y) / 2) * c.height, id: node.id }; });
  await page.mouse.click(spot.x, spot.y); await still(page); const picked = await page.evaluate(() => window.jv.state.selectedRef?.id); await page.screenshot({ path: `${out}/see-through.png` });
  check('a click goes through see-through parts', picked === spot.id, `${picked} ${JSON.stringify(spot)}`);

  await press(page, 'review-save-view'); await page.keyboard.press('Enter'); await page.locator('.json-viewer-review-item').waitFor(); const file = await save(page, 'review-export'), only = lines((await save(page, 'list-parts')).text), said = await status(page);
  check('a list has only what is shown solid', only.length === 2 && only[1].startsWith('VALVE 1') && /1 part\. Only what is shown is counted: 1 of 8 items/.test(said), said);
  await press(page, 'list-supports'); await until('no supports are shown'); await press(page, 'see-through'); const off = await drawn(); await press(page, 'undo'); const undone = await drawn(); await press(page, 'show-all'); const all = await drawn();
  check('pressed again it ends, Undo brings it back, Show All ends it', off.faint === 0 && off.solid === off.all && undone.faint === on.faint && all.faint === 0 && !(await lit()), JSON.stringify([off, undone, all]));
  await page.locator('[data-review-go]').click(); await still(page); const again = await drawn(), kept = JSON.parse(file.text).items[0].view.seeThrough; check('a saved view keeps it', kept === true && again.faint === on.faint, JSON.stringify(again)); await press(page, 'show-all');

  const parts = await save(page, 'list-parts'), supports = await save(page, 'list-supports'), line = await save(page, 'list-lines'), [head, one] = lines(line.text).map((text) => text.split(',')), value = (title) => one[head.indexOf(title)];
  check('the three lists hold the whole model', /-parts\.csv$/.test(parts.name) && lines(parts.text).length === 8 && lines(supports.text).length === 2 && lines(line.text).length === 2 && value('Line names') === '/LINE-1' && value('Straight pipe m') === '2.638' && value('Sizes DN') === '100' && value('Valves') === '1' && value('Supports') === '1', one.join());
  const uxml = await save(page, 'export-uxml'); await page.locator('input[type=file][accept^=".uxml"]').setInputFiles({ name: 'plant.uxml', mimeType: 'application/xml', buffer: Buffer.from(uxml.text) }); await page.waitForFunction(() => window.jv.state.uxmlKind === 'uxml' && window.jv.state.previewRenderer); await shown(page); const from = lines((await save(page, 'list-lines')).text)[1];
  check('opened from its UXML, the line has the same sizes, lengths and counts', from === one.join(), from);
  check('no page errors, lists', errors.length === 0, errors.slice(0, 3).join(' | '));
}
// Find by attribute: conditions, the buttons for all that was found, and saved searches.
async function findCase() {
  const { page, errors } = await open(`?rvm=${rvm}`); await shown(page); page.setDefaultTimeout(12000);
  const row = (i) => page.locator('[data-jvs-condition]').nth(i), part = (name) => page.locator(`[data-jvs-${name}]`), count = () => page.locator('.json-viewer-search-count').textContent(), found = () => page.locator('.json-viewer-search-row').count(), all = (action) => page.locator(`[data-jvs-all] [data-result-action="${action}"]`).click();
  const fill = async (i, name, test, value) => { await row(i).locator('[data-condition="name"]').fill(name); await row(i).locator('[data-condition="test"]').selectOption(test); if (value !== undefined) await row(i).locator('[data-condition="value"]').fill(value); };
  const model = () => page.evaluate(() => { const { state } = window.jv; return { selected: state.selectedRefs.length, visible: state.visibilityStats.visible, open: document.getElementById('json-viewer-search-dialog').getAttribute('aria-hidden') === 'false' }; });
  await page.keyboard.press('/'); await part('add').click(); await fill(0, 'type', 'is', 'pipe'); const pipes = await count(), offered = await row(0).locator('datalist option').evaluateAll((options) => options.map((option) => option.value));
  check('a condition finds the pipes, and the values of the attribute are offered', pipes === '3 items' && offered.includes('Valve') && await part('any').isHidden(), `${pipes} ${offered.join()}`);
  await part('add').click(); await fill(1, 'Length mm', 'min', '900'); const long = await count(), hit = await page.locator('.json-viewer-search-hits').textContent(); await page.screenshot({ path: `${out}/find.png` }); await part('any').selectOption('any'); await fill(1, 'Type', 'is', 'Valve'); const either = await count();
  check('all conditions, or any of them', long === '1 item' && hit === 'Type: Pipe, Length mm: 1000' && either === '4 items', `${long} ${hit} ${either}`);
  await part('name').fill('Pipes and valve'); await part('save').click(); await all('isolate'); const only = await model(); await press(page, 'undo'); const undone = await model();
  check('Show only these selects and shows them, one Undo takes it back', only.selected === 4 && only.visible === 6 && !only.open && undone.visible === 11 && undone.selected === 1, JSON.stringify([only, undone]));

  await page.reload(); await page.waitForFunction(() => window.jv); await shown(page); await press(page, 'search-open'); const fresh = await part('conditions').locator('> *').count(); await part('saved').selectOption('Pipes and valve'); const back = await count();
  await all('hide'); const hidden = await model(); await part('delete').click(); const left = await part('saved').locator('option').count();
  check('a saved search is there after a reload, and can be deleted', fresh === 0 && back === '4 items' && hidden.visible === 5 && hidden.open && left === 1, JSON.stringify({ fresh, back, hidden, left })); await press(page, 'show-all');
  await fill(0, 'nothing-like-this', 'has', 'x'); await row(1).locator('[data-condition-remove]').click(); const unknown = await part('results').textContent(); await row(0).locator('[data-condition-remove]').click(); await part('query').fill('VALVE'); const text = await found(); await page.keyboard.press('Enter'); const picked = await model();
  check('an unknown attribute is named; the text field works as before', unknown.includes('No item has an attribute nothing-like-this.') && text === 1 && picked.selected === 1 && !picked.open, `${unknown} ${text} ${JSON.stringify(picked)}`);
  check('no page errors, find', errors.length === 0, errors.slice(0, 3).join(' | '));
}
// A large model: how much is drawn and made, and that moving the view goes by what is under the pointer.
async function speedCase() {
  const { page, errors } = await open(''); page.setDefaultTimeout(30000);
  const p = (x, y) => ({ x, y, z: 0 }), part = (type, name, a, b) => ({ type, name, attributes: { TYPE: type, APOS: a, LPOS: b, ABORE: '100mm' } }), LINES = 40, PARTS = 150;
  const tree = Array.from({ length: LINES }, (_, l) => ({ type: 'BRANCH', name: `/BIG-${l}/B1`, attributes: { HPOS: p(0, l * 600), TPOS: p(PARTS * 500, l * 600) }, children: Array.from({ length: PARTS }, (_, i) => part(i % 5 === 4 ? 'VALV' : 'PIPE', `PART ${i + 1} of BRANCH /BIG-${l}/B1`, p(i * 500, l * 600), p((i + 1) * 500, l * 600))) }));
  await page.locator('input[type=file][accept^=".uxml"]').setInputFiles({ name: 'big.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(tree)) }); await page.waitForFunction(() => window.jv.state.model?.source?.fileName === 'big.json'); await shown(page);
  const canvas = page.locator('.json-viewer-webgl-canvas'), box = await canvas.boundingBox(), middle = [box.x + box.width / 2, box.y + box.height / 2], settle = () => still(page);
  const look = () => page.evaluate(() => { const { state, handles } = window.jv, { renderer, rootGroup } = state.previewRenderer; return { parts: rootGroup.children.length, calls: renderer.info.render.calls, rows: handles.hierarchyList.treeView.listed.length, made: handles.hierarchyList.querySelectorAll('.json-viewer-tree-item').length, ratio: renderer.getPixelRatio() }; });
  await press(page, 'tree-unfold-all'); await settle(); const all = await look(); await page.evaluate(() => { window.jv.handles.hierarchyList.scrollTop = 1e6; }); await page.waitForFunction(() => [...document.querySelectorAll('.json-viewer-tree-row')].at(-1)?.textContent.startsWith('PART 150')).catch(() => {}); const last = await page.locator('.json-viewer-tree-row').last().innerText();
  check('thousands of parts are drawn in a few blocks, and the tree makes only the rows in view', all.parts > 6000 && all.calls < 60 && all.rows > 6000 && all.made < 100 && last.startsWith('PART 150'), `${JSON.stringify(all)} ${last.split('\n')[0]}`);

  const frame = () => page.evaluate(() => window.jv.state.previewRenderer.renderer.info.render.frame), frames = async () => { const from = await frame(); await settle(); return (await frame()) - from; };
  await settle(); const from = await frame(); await page.locator('.json-viewer-tree-row').last().click(); await page.waitForFunction((n) => window.jv.state.selectedRef.type === 'node' && window.jv.state.previewRenderer.renderer.info.render.frame > n, from); await settle(); const count = (await frame()) - from, idle = await frames();
  check('a click in the tree draws one or two frames, and nothing is drawn at rest', count > 0 && count <= 2 && idle === 0, `${count} ${idle}`);

  // A part near the middle of the view, and where it is on the screen.
  await press(page, 'clear-selection'); await press(page, 'view-iso'); await press(page, 'fit'); await settle();
  const pointAt = (x, y) => page.evaluate(async ([a, b]) => { const { pickStagePreviewPoint } = await import('/stage/render/StagePreviewPicking.js'); return pickStagePreviewPoint(window.jv.state.previewRenderer, a, b)?.toArray() || null; }, [x, y]);
  const onScreen = (point) => page.evaluate(([x, y, z]) => { const { camera, cameraControls, renderer } = window.jv.state.previewRenderer, v = cameraControls.target.clone().set(x, y, z), away = v.distanceTo(camera.position), c = renderer.domElement.getBoundingClientRect(); v.project(camera); return [c.left + ((v.x + 1) / 2) * c.width, c.top + ((1 - v.y) / 2) * c.height, away]; }, point);
  let at = null, point = null; for (let i = 0; i < 60 && !point; i += 1) { at = [Math.round(middle[0]) - 150, Math.round(middle[1]) - 60 + i * 2]; point = await pointAt(...at); }
  const start = await onScreen(point); await page.mouse.move(...at); for (let i = 0; i < 40; i += 1) await page.mouse.wheel(0, -480); await settle(); const near = await onScreen(point);
  check('zooming goes to what is under the pointer, and it stays there', Math.hypot(near[0] - at[0], near[1] - at[1]) < 1.5 && near[2] < start[2] / 50, `${start.map(Math.round)} -> ${near.map(Math.round)}`);
  const grip = await pointAt(...at); await page.mouse.down({ button: 'right' }); await page.mouse.move(at[0] + 90, at[1] + 40, { steps: 6 }); await page.waitForTimeout(60); const turned = await onScreen(grip); await page.mouse.up({ button: 'right' });
  check('the view turns around what is under the pointer', Math.hypot(turned[0] - at[0], turned[1] - at[1]) < 1.5, turned.map(Math.round).join());
  await settle(); await page.mouse.move(...at); const held = await pointAt(...at); await page.mouse.down({ button: 'middle' }); await page.mouse.move(at[0] + 70, at[1] - 30, { steps: 5 }); await page.waitForTimeout(60); const moved = held && await onScreen(held); await page.mouse.up({ button: 'middle' }); await settle();
  check('a shift keeps hold of what is under the pointer, and the full detail is back at rest', moved && Math.hypot(moved[0] - at[0] - 70, moved[1] - at[1] + 30) < 1.5 && (await look()).ratio === all.ratio, moved?.map(Math.round).join()); await page.screenshot({ path: `${out}/speed.png` });

  // Right in front of a part, then beside it: what is farther off sets the pace, or a shift over open space would hardly move the view.
  await press(page, 'view-iso'); await press(page, 'fit'); await settle(); for (let i = 0; i < 12; i += 1) await page.mouse.wheel(0, -480); await settle();
  const empty = await page.evaluate(async () => { const { pickStagePreviewPoint } = await import('/stage/render/StagePreviewPicking.js'), { renderer } = window.jv.state.previewRenderer, c = renderer.domElement.getBoundingClientRect(); for (let y = 40; y < c.height - 40; y += 7) for (let x = 40; x < c.width - 40; x += 7) if (!pickStagePreviewPoint(window.jv.state.previewRenderer, c.left + x, c.top + y)) return [c.left + x, c.top + y]; return null; });
  const radius = () => page.evaluate(() => window.jv.state.previewRenderer.cameraControls.radius); await page.evaluate(() => { const { cameraControls: c } = window.jv.state.previewRenderer, back = c.rendererState.camera.position.clone().sub(c.target).normalize(); c.target.addScaledVector(back, c.radius - 0.5); c.radius = 0.5; }); await page.mouse.move(...empty); await page.mouse.down({ button: 'middle' }); const pace = await radius(); await page.mouse.up({ button: 'middle' });
  check('over open space, what else is in view sets the pace', pace > 100, `${empty} ${Math.round(pace)}`);

  const row = page.locator('.json-viewer-tree-row'), key = (k) => page.keyboard.press(k), focused = () => page.evaluate(() => document.activeElement.textContent); await press(page, 'tree-fold-all'); await row.nth(1).focus(); await key('ArrowRight'); for (let i = 0; i < 70; i += 1) await key('ArrowDown'); const down = await focused(); await key('ArrowLeft'); const up = await focused();
  check('the arrow keys go on past the rows in view', down.startsWith('PART 70') && up.startsWith('/BIG-0/B1'), `${down} ${up}`);
  check('no page errors, speed', errors.length === 0, errors.slice(0, 3).join(' | '));
}
// Measuring on an invented rack: two pipes side by side with an elbow on one, and a third pipe across above them. All DN 100, 114.3 mm.
async function measureCase() {
  const { page, errors } = await open(''); page.setDefaultTimeout(15000);
  const p = (x, y, z = 0) => ({ x, y, z }), part = (type, name, a, b, extra = {}) => ({ type, name, attributes: { TYPE: type, APOS: a, LPOS: b, ABORE: '100mm', LBORE: '100mm', ...extra } }), branch = (name, from, to, children) => ({ type: 'BRANCH', name, attributes: { HPOS: from, TPOS: to }, children });
  const rack = [branch('/R1/B1', p(0, 0), p(2152, 1000), [part('PIPE', 'PIPE A', p(0, 0), p(2000, 0)), part('ELBO', 'ELBOW A', p(2000, 0), p(2152, 152), { POS: p(2152, 0) }), part('PIPE', 'PIPE B', p(2152, 152), p(2152, 1000))]), branch('/R2/B1', p(0, 500), p(2000, 500), [part('PIPE', 'PIPE C', p(0, 500), p(2000, 500))]), branch('/R3/B1', p(1000, -300, 400), p(1000, 800, 400), [part('PIPE', 'PIPE D', p(1000, -300, 400), p(1000, 800, 400))])];
  await page.locator('input[type=file][accept^=".uxml"]').setInputFiles({ name: 'rack.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(rack)) }); await page.waitForFunction(() => window.jv.state.model?.source?.fileName === 'rack.json'); await shown(page); await press(page, 'view-iso'); await still(page);
  const at = (x, y, z, dx = 0, dy = 0) => page.evaluate(([a, b, c, right, down]) => { const { camera, cameraControls, renderer } = window.jv.state.previewRenderer, v = cameraControls.target.clone().set(a, b, c).project(camera), box = renderer.domElement.getBoundingClientRect(); return [box.left + ((v.x + 1) / 2) * box.width + right, box.top + ((1 - v.y) / 2) * box.height + down]; }, [x, y, z, dx, dy]);
  const hint = page.locator('.json-viewer-snap-hint'), readout = () => page.locator('.json-viewer-measure-readout').innerText(), measure = async (a, b, key) => { if (key) await page.keyboard.down(key); await page.mouse.click(...a); await page.mouse.click(...b); if (key) await page.keyboard.up(key); return readout(); };
  const over = async (point) => { await page.mouse.move(...point); await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 40))))); return (await hint.isVisible()) ? hint.innerText() : ''; }, frames = () => page.evaluate(() => window.jv.state.previewRenderer.renderer.info.render.frame);
  await press(page, 'tool-measure'); await still(page); const before = await frames(), names = [await over(await at(300, 0, 0, 0, -3)), await over(await at(5, 0, 0)), await over(await at(2120, 30, 0)), await over(await at(300, 250, 0))], drawn = (await frames()) - before; await over(await at(2120, 30, 0)); await page.screenshot({ path: `${out}/measure-hint.png` });
  check('the mark says what would be taken, without drawing a frame', names.join() === 'Centre line,End,Corner of the bend,' && drawn === 0, `${names.join()} ${drawn}`);

  const pipe = await measure(await at(8, 0, 0, 0, -4), await at(1960, 0, 0, 0, 3)); check('the two ends of a pipe give its length', /^Distance: 2000\.00 mm \(2\.000 m\) \| E 2000, N 0, U 0 \| in plan 2000 mm\nFrom the end of PIPE A to the end of PIPE A$/.test(pipe), pipe.replace(/\n/g, ' / '));
  const bend = await measure(await at(4, 0, 0), await at(2120, 30, 0)); check('an elbow gives the point where its lines meet', bend.startsWith('Distance: 2152.00 mm') && bend.includes('to the corner of ELBOW A'), bend.replace(/\n/g, ' / '));
  const side = await measure(await at(400, 0, 0), await at(700, 500, 0)); await page.screenshot({ path: `${out}/measure.png` }); check('two pipes side by side give their spacing and the free space', side.endsWith('Side by side, centre lines 500 mm apart, 385.7 mm clear (OD 114.3 and 114.3 mm)') && side.includes('From the centre line of PIPE A to the centre line of PIPE C'), side.replace(/\n/g, ' / '));
  const across = await measure(await at(400, 0, 0), await at(1000, -200, 400)); check('two pipes across give the shortest way between them', across.includes('Shortest way between the centre lines 400 mm, 285.7 mm clear'), across.replace(/\n/g, ' / '));
  const wall = await measure(await at(400, 0, 0), await at(700, 500, 0), 'Shift'); check('Shift takes the surface', /From the surface of PIPE A to the surface of PIPE C$/.test(wall) && !wall.startsWith(side.split(' | ')[0]), wall.replace(/\n/g, ' / '));
  const width = await page.evaluate(async () => { const { state } = window.jv, { stageRefBox } = await import('/stage/render/StagePreviewExtents.js'), box = stageRefBox(state.previewRenderer, state.model, { type: 'node', id: state.model.hierarchy.nodes.find((n) => n.name === 'PIPE C').id }); return +(box[5] - box[2]).toFixed(1); }); check('a DN 100 pipe of a staged JSON is drawn 114.3 mm wide', width === 114.3, width);
  const selected = await page.evaluate(() => window.jv.state.selectedRef.type); check('measuring does not change the selection', selected === 'root', selected);

  // Clipped away, the end of a pipe cannot be taken.
  await page.keyboard.press('Escape'); const gone = [await hint.isVisible(), await page.evaluate(() => window.jv.state.previewRenderer.measureTool.group.children.length)];
  await page.locator('input[type=file][accept^=".rvm"]').setInputFiles({ name: 'known.rvm', mimeType: 'application/octet-stream', buffer: readFileSync(new URL('./known.rvm', import.meta.url)) }); await page.waitForFunction(() => window.jv.state.model?.source?.fileName === 'known.rvm'); await shown(page); await press(page, 'view-iso'); await still(page); await press(page, 'tool-measure');
  const line = await measure(await at(0.01, 0, 1), await at(0.99, 0, 1)); check('an RVM in metres snaps too, and Esc clears a measurement', line.startsWith('Distance: 1.000 m (1000 mm) | E 1000, N 0, U 0') && !gone[0] && gone[1] === 0, `${line.replace(/\n/g, ' / ')} ${gone}`);
  const corner = await page.evaluate(() => { const box = window.jv.state.previewRenderer.rootGroup.children.find((object) => object.geometry.type === 'BoxGeometry'), { width, height, depth } = box.geometry.parameters, to = window.jv.state.previewRenderer.camera.position; return [[-1, 1], [-1, 1], [-1, 1]].reduce((list, signs) => list.flatMap((one) => signs.map((sign) => [...one, sign])), [[]]).map(([a, b, c]) => box.position.clone().set((a * width) / 2, (b * height) / 2, (c * depth) / 2).applyMatrix4(box.matrixWorld)).sort((a, b) => a.distanceTo(to) - b.distanceTo(to))[0].toArray(); });
  const found = await over(await at(...corner, 4, 3)); check('a flat part offers its corners', found === 'Corner', found);
  check('no page errors, measure', errors.length === 0, errors.slice(0, 3).join(' | '));
}
const lines = (text) => text.replace(/^\uFEFF/, '').trimEnd().split('\r\n');
// Several files at once: the same line as an RVM in metres and as its own UXML in millimetres has to lie in the same place.
async function filesCase() {
  const { page, errors } = await open(''); page.setDefaultTimeout(30000); const near = (name) => ({ name, mimeType: 'application/octet-stream', buffer: readFileSync(new URL(`./${name}`, import.meta.url)) }), text = (name, body) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(body) });
  const pick = async (input, files, until) => { await page.locator(input).setInputFiles(files); await page.waitForFunction((words) => window.jv.state.statusText.includes(words), until); await still(page); }, OPEN = 'input[accept=".rvm,.att,.txt"]', ADD = 'input[accept^=".json,.uxml"]';
  const look = () => page.evaluate(() => {
    const { state, handles } = window.jv, { model, previewRenderer } = state, files = model.files || [], boxes = files.map(() => []), elbows = new Set(model.hierarchy.nodes.filter((node) => /^ELBOW/.test(node.name)).map((node) => node.id));
    for (const object of previewRenderer.rootGroup.children) { if (!elbows.has(object.userData.nodeId)) continue; object.geometry.computeBoundingBox(); const b = object.geometry.boundingBox.clone().applyMatrix4(object.matrixWorld), at = files.findLastIndex((file) => object.userData.nodeId.startsWith(file.prefix)); if (at >= 0) boxes[at].push([...b.min.toArray(), ...b.max.toArray()]); }
    const box = (all) => all[0]?.map((_, i) => (i < 3 ? Math.min : Math.max)(...all.map((one) => one[i])));
    return { files: files.map((file) => file.name), boxes: boxes.map(box), rows: handles.hierarchyList.treeView.list.rows().map((row) => row.label), shapes: model.primitives.length, drawn: previewRenderer.rootGroup.children.length, visible: state.visibilityStats.visible, status: state.statusText };
  });
  await pick(OPEN, [near('known.rvm')], 'UXML:'); const alone = await look(), saved = await save(page, 'export-uxml'), nodes = await page.evaluate(() => window.jv.state.model.hierarchy.nodes.length);
  const list = lines((await save(page, 'list-lines')).text);
  await page.evaluate(() => { for (const object of window.jv.state.previewRenderer.rootGroup.children) object.userData.seen = true; });
  await pick(ADD, [text('same.uxml', saved.text)], 'Added same.uxml'); const two = await look(), seen = await page.evaluate(() => window.jv.state.previewRenderer.rootGroup.children.filter((object) => object.userData.seen).length), off = Math.max(...two.boxes[0].map((value, i) => Math.abs(value - two.boxes[1][i]))); await page.screenshot({ path: `${out}/files.png` });
  check('an elbow of a file in mm lies where the same elbow in metres lies', two.files.join() === 'known.rvm,same.uxml' && off < 0.01 && !two.status.includes('away') && two.shapes > alone.shapes && seen === alone.drawn, `${seen} parts not made again, ${off.toFixed(4)} m off, ${two.status}`);
  check('each file has its row in the tree, and the added one comes in folded', two.rows.includes('known.rvm') && two.rows.at(-1) === 'same.uxml' && two.rows.length === alone.rows.length + 2, two.rows.join(' | '));
  const both = lines((await save(page, 'list-lines')).text).map((line) => line.split(',')), one = list[1]; check('the lists say which file a line is in, and keep the lines of the files apart', both.length === 3 && both[0][0] === 'File' && both[1].slice(1).join() === one && both[2][0] === 'same.uxml' && both[2].slice(1).join() === one, both.map((row) => row.slice(0, 5).join()).join(' | '));

  // What is hidden, coloured or saved goes by the file as well.
  const file = page.locator('.json-viewer-tree-item.is-file-row').last(); await file.locator('.json-viewer-tree-row').click(); await press(page, 'hide-selection'); const hidden = await look(); await press(page, 'undo');
  const own = await save(page, 'export-uxml'), first = await (async () => { await page.locator('.json-viewer-tree-item.is-file-row').first().locator('.json-viewer-tree-row').click(); return save(page, 'export-uxml'); })();
  check('a whole file is hidden by its row', hidden.visible === hidden.drawn - (two.drawn - alone.drawn), `${hidden.visible} of ${hidden.drawn}`);
  check('Save UXML saves the file of the selected item', own.name === 'same.uxml' && first.name === 'known.uxml' && first.text === saved.text, `${own.name} ${first.name}`);
  const colours = await page.evaluate(async () => { const { state, handles } = window.jv; handles.colorBySelect.value = 'size'; handles.colorBySelect.dispatchEvent(new Event('change', { bubbles: true })); const { prefix } = state.model.files[1], groups = state.coloring.groups.map(({ label, refs }) => `${label}: ${refs.filter((ref) => !ref.id.startsWith(prefix)).length} and ${refs.filter((ref) => ref.id.startsWith(prefix)).length}`); handles.colorBySelect.value = 'default'; handles.colorBySelect.dispatchEvent(new Event('change', { bubbles: true })); return groups; }); check('Color By covers both files', /^DN 100: [1-9]\d* and [1-9]/.test(colours[0]), colours.join(', '));
  await press(page, 'show-uxml-route'); const route = await status(page); await press(page, 'show-uxml-route'); console.log('     ', route);

  // A saved view that is about a part of the second file, seen again without it and with it.
  await page.evaluate(() => { const { state, handles } = window.jv, valve = state.model.hierarchy.nodes.findLast((node) => /VALV/.test(node.name)); handles.hierarchyList.treeView.folded.clear(); handles.hierarchyList.treeView.refresh(); handles.hierarchyList.querySelector(`[data-ref-id="${valve.id}"]`).click(); });
  await press(page, 'isolate-selection'); const only = (await look()).visible; await press(page, 'review-save-view'); await page.keyboard.press('Enter'); await press(page, 'show-all'); await page.locator('[data-close-file]').click(); await still(page); const closed = await look();
  check('a file is closed by its row, and the first is as it was', closed.files.length === 0 && closed.shapes === alone.shapes && closed.rows.join() === alone.rows.join() && await page.evaluate(() => window.jv.state.model.hierarchy.nodes.length) === nodes, closed.status);
  await page.locator('[data-review-go]').click(); await still(page); const without = await look(); await pick(ADD, [text('same.uxml', saved.text)], 'Added same.uxml'); await page.locator('[data-review-go]').click(); await still(page); const again = await look();
  check('a view of a part in a closed file says so, and works once the file is there again', without.visible === without.drawn && /not open/.test(without.status) && again.visible === only && only < again.drawn && !/not open/.test(again.status), `${without.status} | ${again.visible} ${again.status}`); await press(page, 'show-all');

  // Chosen together, with the attribute text of one of them, and one that is no model.
  await page.locator(OPEN).setInputFiles([near('known.rvm'), near('e3d-forms.rvm'), near('e3d-forms.att'), text('broken.json', '{')]); await page.waitForFunction(() => /broken.json was not added/.test(window.jv.state.statusText)); await still(page); const chosen = await look(), attributes = await page.evaluate(() => { const { model } = window.jv.state, [, file] = model.files; return model.hierarchy.nodes.slice(...file.nodes).filter((node) => node.attributes?.TYPE).length; });
  check('files chosen together open together, each RVM with its own text', chosen.files.join() === 'known.rvm,e3d-forms.rvm' && attributes > 0, `${attributes} ${chosen.status}`);
  await page.keyboard.press('/'); await page.locator('[data-jvs-add]').click(); await page.locator('[data-condition="name"]').fill('File'); await page.locator('[data-condition="test"]').selectOption('is'); await page.locator('[data-condition="value"]').fill('e3d-forms.rvm'); const found = await page.locator('.json-viewer-search-count').textContent(); check('Find goes by file', /^[1-9]\d* items$/.test(found), found);
  check('no page errors, files', errors.length === 0, errors.slice(0, 3).join(' | '));
}
// The packed forms of UXML, .uxml.gz and .uxmlz: saved, opened, added, given by the address, and refused when damaged.
async function packagesCase() {
  const { page, errors } = await open(`?rvm=${rvm}`), first = await shown(page); page.setDefaultTimeout(30000); const OPEN = 'input[accept^=".uxml"]', ADD = 'input[accept^=".json,.uxml"]', steel = readFileSync(new URL('./steel-sections.uxmlz', import.meta.url));
  const file = (name, buffer) => ({ name, mimeType: 'application/octet-stream', buffer }), saved = async (action) => { const [got] = await Promise.all([page.waitForEvent('download'), press(page, action)]); return file(got.suggestedFilename(), readFileSync(await got.path())); };
  const plain = await saved('export-uxml'), gzip = await saved('export-uxml-gz'), said = await status(page), zip = await saved('export-uxmlz'), stem = plain.name.replace('.uxml', '');
  check('the packed forms are saved under their own names and are smaller', gzip.name === `${stem}.uxml.gz` && zip.name === `${stem}.uxmlz` && gzip.buffer.length * 3 < plain.buffer.length && said.includes(gzip.name), `${plain.buffer.length}, ${gzip.buffer.length}, ${zip.buffer.length} bytes, ${said}`);
  let plainHash; for (const one of [plain, gzip, zip]) {
    await page.locator(OPEN).setInputFiles(one); await page.waitForFunction((name) => window.jv.state.sourceFileName === name && window.jv.state.uxml, one.name); const seen = await shown(page), again = await saved('export-uxml'), hash = await page.evaluate(() => window.jv.state.fileHash); plainHash ||= hash;
    check(`${one.name} opens as the same UXML`, seen.kind === 'uxml' && seen.segments === first.segments && again.name === plain.name && again.buffer.equals(plain.buffer) && hash === plainHash, seen.status);
  }
  await page.locator(ADD).setInputFiles(file('steel.uxmlz', steel)); await page.waitForFunction(() => window.jv.state.statusText.includes('Added steel.uxmlz')); await still(page);
  const notes = await page.evaluate(() => window.jv.state.workerDiagnostics.map((one) => one.code)); check('a SteelSections package is added to a model, with notes on the rest of it', notes.includes('UXML_PACKAGE_HOLDS_MORE') && notes.includes('UXML_STEEL'), await status(page));
  await page.locator(ADD).setInputFiles(file('cut.uxmlz', steel.subarray(0, 4000))); await page.waitForFunction(() => /cut.uxmlz was not added: the end of the package is missing/.test(window.jv.state.statusText)); check('a damaged package is not added, and the models stay', await page.evaluate(() => window.jv.state.model.files.length) === 2, await status(page));
  await page.locator(OPEN).setInputFiles(file('cut.uxml.gz', gzip.buffer.subarray(0, 300))); await page.waitForFunction(() => window.jv.state.workerDiagnostics.some((one) => one.code === 'UXML_PACKAGE_DAMAGED')); const text = await page.locator('.json-viewer-shell').innerText(); check('a damaged file is refused with the reason', text.includes('damaged or cut short'), await status(page));
  await page.locator(OPEN).setInputFiles(file('steel.uxmlz', steel)); await page.waitForFunction(() => window.jv.state.sourceFileName === 'steel.uxmlz' && window.jv.state.uxml); await shown(page); await page.screenshot({ path: `${out}/packages.png` });
  const later = Buffer.from(plain.buffer.toString().replace('uxml-topology-v1', 'uxml-topology-v9')); await page.locator(OPEN).setInputFiles(file('later.uxml', later)); await page.waitForFunction(() => window.jv.state.sourceFileName === 'later.uxml' && window.jv.state.uxml); const opened = await shown(page), toast = await page.locator('#app-toast-container').innerText(); await page.screenshot({ path: `${out}/version.png` });
  check('another schema version opens with a warning on the screen', opened.shapes > 0 && opened.segments === first.segments && /^Opened with warnings: The file is "uxml-topology-v9"/.test(opened.status) && toast.includes('later.uxml was opened with warnings'), opened.status);
  const kept = await saved('export-uxml'), keptStatus = await status(page); check('and is saved as it was', kept.buffer.equals(later) && keptStatus.includes('the text of the file as it was'), keptStatus);
  await page.locator(ADD).setInputFiles(file('later.uxml', later)); await page.waitForFunction(() => window.jv.state.statusText.includes('Added later.uxml')); await still(page); check('it can be added as well', await page.evaluate(() => window.jv.state.model.files.length) === 2, await status(page));
  const { page: linked, errors: more } = await open('?uxml=tests/uxml/steel-sections.uxmlz'), seen = await shown(linked); check('a package opens by its address', seen.shapes === 3 && seen.kind === 'uxml', seen.status);
  check('no page errors, packages', errors.length + more.length === 0, [...errors, ...more].slice(0, 3).join(' | '));
}
const cases = { staged: stagedCase, rvm: rvmCase, repair: repairCase, tools: toolsCase, review: reviewCase, kept: keptCase, navis: navisCase, lists: listsCase, find: findCase, speed: speedCase, files: filesCase, measure: measureCase, packages: packagesCase }, only = process.env.ONLY; // ONLY=repair runs one case
// Three at a time, the longest first: with all at once a small machine is so slow that waiting times run out.
const waiting = Object.entries(cases).filter(([name]) => !only || name === only).sort(([a], [b]) => ['speed', 'staged'].indexOf(b) - ['speed', 'staged'].indexOf(a));
await Promise.all([1, 2, 3].map(async () => { while (waiting.length) { const [name, run] = waiting.shift(); await run().catch((error) => check(`case ${name} finished`, false, String(error).slice(0, 600))); } }));
if (failed) for (const context of browser.contexts()) for (const page of context.pages()) console.log('      left at:', await status(page).catch(() => '')); // Says where a case that did not finish was waiting.
await browser.close(); server.close(); console.log(failed ? `${failed} FAILED` : 'all passed'); process.exitCode = failed ? 1 : 0;
