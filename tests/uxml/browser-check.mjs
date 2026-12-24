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
async function shown(page) {
  await page.waitForFunction(() => document.querySelector('.json-viewer-modal-dialog') || window.jv.state.previewRenderer?.rootGroup?.children.length || window.jv.state.validationErrors.length);
  const apply = page.locator('.json-viewer-modal-dialog button:has-text("Apply & Load")'); if (await apply.count()) await apply.first().click();
  await page.waitForFunction(() => window.jv.state.previewRenderer?.rootGroup?.children.length > 0);
  await page.waitForTimeout(500);
  return page.evaluate(() => ({ status: window.jv.state.statusText, shapes: window.jv.state.model.primitives.length, segments: window.jv.state.uxml?.segments.length, kind: window.jv.state.uxmlKind }));
}
const press = (page, action) => page.evaluate((a) => document.querySelector(`[data-action="${a}"]`).click(), action), status = (page) => page.evaluate(() => window.jv.state.statusText);
const save = async (page, action) => { const [file] = await Promise.all([page.waitForEvent('download'), press(page, action)]); return { name: file.suggestedFilename(), text: readFileSync(await file.path(), 'utf8') }; };

async function stagedCase() {
  const started = Date.now(), { page, errors } = await open(`?stageJson=${staged}`), first = await shown(page);
  check('the JSON tab opens first and the other two are gone', await page.evaluate(() => { const text = document.body.innerText; return text.includes('3D Json Viewer') && !text.includes('3D RVM Viewer'); }));
  check('staged JSON is shown from its UXML', first.segments > 0 && first.kind === 'staged-json', `${first.status} (${Date.now() - started} ms with the dialog)`);
  const opening = await page.evaluate(() => { const rows = [...window.jv.handles.hierarchyList.children], shown = rows.filter((row) => row.offsetParent); return { all: rows.length, shown: shown.length, deepest: Math.max(...shown.map((row) => Number(row.style.getPropertyValue('--json-tree-depth')))) }; });
  check('a large tree opens folded', opening.all > 1000 && opening.deepest === 1, JSON.stringify(opening)); // Its branches all stand right below the root.
  await press(page, 'show-uxml-route'); console.log('     ', await status(page)); await press(page, 'show-uxml-restraints'); const drawn = await status(page); check('restraints are drawn', /[1-9]\d* shown/.test(drawn), drawn);
  await page.waitForTimeout(400); await page.screenshot({ path: `${out}/staged-overlay.png` });
  const file = await save(page, 'export-uxml'), report = JSON.parse((await save(page, 'validate-uxml')).text); check('Save UXML and UXML QA download files', /\.uxml$/.test(file.name) && report.summary.connectedGroups > 0 && report.groupReview.summary.groups === report.summary.connectedGroups, `${file.name} ${(file.text.length / 1e6).toFixed(1)} MB, ${report.counts}`);
  await press(page, 'repair-uxml'); const dialog = page.locator('dialog.json-viewer-uxml-repair-dialog'); await dialog.waitFor();
  await dialog.locator('[data-repair-action="preview"]').click(); await page.waitForTimeout(100); console.log('     repair preview:', (await dialog.locator('[data-repair-result]').textContent()).slice(0, 160));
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
  const list = () => page.evaluate(() => { const rows = [...window.jv.handles.hierarchyList.children]; return { all: rows.length, shown: rows.filter((row) => row.offsetParent).length, selected: window.jv.state.selectedKeys.size, selectedShown: rows.some((row) => row.offsetParent && row.querySelector('.is-selected')) }; });
  await press(page, 'tree-fold-all'); const folded = await list(); await press(page, 'multi-select-all'); const ticked = await list();
  await press(page, 'search-open'); await page.locator('[data-jvs-query]').fill('ELBOW'); await page.locator('[data-result-action="fit"]').first().click(); const found = await list();
  await press(page, 'tree-unfold-all'); const unfolded = await list();
  check('folding hides rows, All still takes them, and Find unfolds to its row', folded.shown < folded.all && ticked.selected === ticked.all && found.selectedShown && found.shown > folded.shown && unfolded.shown === unfolded.all, JSON.stringify({ folded, ticked, found, unfolded }));
  await press(page, 'show-uxml-route'); console.log('     ', await status(page)); await page.waitForTimeout(400); await page.screenshot({ path: `${out}/rvm-route.png` });
  const cii = await save(page, 'export-cii-uxml'); check('UXML for CII saves the form with named ports', /-cii\.uxml$/.test(cii.name) && cii.text.startsWith('<UXML ') && cii.text.includes('piping-adapter/v1') && cii.text.includes('PIPE_END_1'), await status(page));
  const file = await save(page, 'export-uxml'); await page.locator('input[type=file][accept^=".uxml"]').setInputFiles({ name: file.name, mimeType: 'application/xml', buffer: Buffer.from(file.text) });
  await page.waitForFunction(() => window.jv.state.uxmlKind === 'uxml'); const second = await shown(page); check('the UXML saved from the RVM opens', second.segments === first.segments, second.status);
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

  await select('/VALVE-12'); await press(page, 'view-front'); await press(page, 'fit-selection'); await page.waitForTimeout(200); const box = await canvas.boundingBox(), middle = [box.x + box.width / 2, box.y + box.height / 2];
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
const cases = { staged: stagedCase, rvm: rvmCase, repair: repairCase, tools: toolsCase }, only = process.env.ONLY; // ONLY=repair runs one case
const results = await Promise.allSettled(Object.entries(cases).filter(([name]) => !only || name === only).map(([, run]) => run())); for (const r of results) if (r.status === 'rejected') check('case finished', false, String(r.reason).slice(0, 600));
await browser.close(); server.close(); console.log(failed ? `${failed} FAILED` : 'all passed'); process.exitCode = failed ? 1 : 0;
