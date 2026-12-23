// Serves the FILE and EDIT blocks of the plan from memory on top of a clean checkout. Writes nothing.
// OROOT = checkout, PLAN = this document, PR1 = checkout of PR #1, KIT = uxml-axes.mjs, MAPKIT = folder src/graphic-mapping of the kit
import fs, { readFileSync, readdirSync } from 'node:fs';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const { OROOT, PLAN, PR1, KIT, MAPKIT } = process.env, served = new Map(), plan = readFileSync(PLAN, 'utf8');
const copy = (from, to) => served.set(`${OROOT}/${to}`, readFileSync(from, 'utf8'));
if (PR1) for (const dir of ['stage/export', 'stage/ui']) for (const f of readdirSync(`${PR1}/${dir}`)) if (/^JsonViewerUxml/.test(f)) copy(`${PR1}/${dir}/${f}`, `${dir}/${f}`);
if (PR1) copy(`${PR1}/tests/viewer3d-json-tab-shell.test.js`, 'tests/viewer3d-json-tab-shell.test.js');
if (KIT) copy(KIT, 'vendor/uxml-axes/uxml-axes.mjs');
if (MAPKIT) for (const f of readdirSync(MAPKIT)) copy(`${MAPKIT}/${f}`, `vendor/graphic-mapping/${f}`);
for (const [, kind, file, body] of plan.matchAll(/```(?:js|edit)\n\/\/ (FILE|EDIT): (\S+)\n([\s\S]*?)\n```/g)) {
  const target = `${OROOT}/${file}`;
  if (kind === 'FILE') { served.set(target, body); continue; }
  let code = served.get(target) ?? readFileSync(target, 'utf8');
  for (const [, find, put] of body.matchAll(/<<<<\n([\s\S]*?)\n====\n([\s\S]*?)\n>>>>/g)) {
    const count = code.split(find).length - 1;
    if (count !== 1) throw new Error(`${file}: the text to find occurs ${count} times: ${find.slice(0, 90)}`);
    code = code.replace(find, () => put);
  }
  served.set(target, code);
}
globalThis.servedFiles = served;
// Tests also read source files as text.
const readFile = fs.readFileSync, exists = fs.existsSync, key = (f) => (f instanceof URL ? fileURLToPath(f) : String(f));
fs.readFileSync = (f, o) => (served.has(key(f)) ? (o ? served.get(key(f)) : Buffer.from(served.get(key(f)))) : readFile(f, o)); fs.existsSync = (f) => served.has(key(f)) || exists(f); syncBuiltinESMExports();
const pathOf = (specifier, parent) => { try { return fileURLToPath(new URL(specifier, parent?.startsWith('file:') ? parent : pathToFileURL(`${process.cwd()}/`))); } catch { return ''; } };
registerHooks({
  resolve(specifier, context, next) {
    const file = /^(\.|\/|file:)/.test(specifier) ? pathOf(specifier, context.parentURL) : '';
    return served.has(file) ? { url: pathToFileURL(file).href, format: 'module', shortCircuit: true } : next(specifier, context);
  },
  load(url, context, next) {
    const file = url.startsWith('file:') ? fileURLToPath(url.split('?')[0]) : '';
    return served.has(file) ? { format: 'module', source: served.get(file), shortCircuit: true } : next(url, context);
  },
});
