// Prints docs/RETIRED.md: what the 3D Json Viewer tab uses, what only the two hidden tabs use, and all XML code.
// It follows static imports, dynamic imports and new URL(...) with a fixed text. args: checkout root
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
const root = path.resolve(process.argv.at(-1)), link = /(?:import\s+(?:[^'"()]+?\s+from\s+)?|export\s+[^'"()]+?\s+from\s+|import\s*\(\s*|new\s+URL\(\s*)['"]([^'"]+)['"]/g;
const text = (f) => readFileSync(path.join(root, f), 'utf8'), all = [];
(function scan(dir) { for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) { const f = path.join(dir, e.name); if (['.git', 'node_modules', 'tests'].includes(e.name)) continue; if (e.isDirectory()) scan(f); else if (/\.m?js$/.test(e.name)) all.push(f); } })('');
const reach = (roots, stop = []) => { const seen = new Set(), queue = [...roots]; while (queue.length) { const f = queue.pop(); if (seen.has(f) || stop.includes(f) || !/\.m?js$/.test(f) || !existsSync(path.join(root, f))) continue; seen.add(f); for (const m of text(f).matchAll(link)) { const to = m[1].split('?')[0]; if (to.startsWith('.')) queue.push(path.relative(root, path.resolve(root, path.dirname(f), to))); } } return seen; };
const JSON_TAB = ['tabs/viewer3d-json-tab-renderer.js', 'stage/worker/stage-worker.js'], HIDDEN = ['tabs/viewer3d-tab.js', 'tabs/viewer3d-rvm-tab-renderer.js', 'rvm/AvevaJsonAutoConnectOverride.js', 'rvm/RvmFileLoadedBridge.js', 'rvm/AvevaJsonVisibleFallbackPatch.js', 'rvm-viewer/RvmSupportSymbols.js', 'rvm-viewer/RvmSupportIndexAttributeBridge.js', 'tabs/viewer3d-rvm-file-dialog-singleton.js', 'tabs/viewer3d-rvm-uxml-import-addon.js'];
const tab = reach(JSON_TAB), hidden = reach(HIDDEN), shell = reach(['core/app-standalone-runtime.js'], ['tabs/viewer3d-tab.js', 'tabs/viewer3d-rvm-tab-renderer.js', 'tabs/viewer3d-json-tab-renderer.js']);
const lines = (list) => list.reduce((n, f) => n + text(f).split('\n').length, 0), size = (list) => `${list.length} files, ${lines(list)} lines`;
const xml = all.filter((f) => /xml/i.test(f) && !/uxml|TagXml/i.test(f)), only = all.filter((f) => hidden.has(f) && !tab.has(f) && !shell.has(f)), unused = all.filter((f) => !hidden.has(f) && !tab.has(f) && !shell.has(f)), stillUsed = xml.filter((f) => tab.has(f));
const needed = reach(all.filter((f) => !xml.includes(f)));
const list = (files) => files.sort().map((f) => `- \`${f}\``).join('\n');
console.log(`# To be retired

UXML is the only exchange format from now on. XML code and the two hidden tabs are **to be retired**. Nothing listed
here is deleted yet; deleting needs the owner's OK. Do not add new code that imports these files.
Made by \`node tests/uxml/retire-list.mjs .\`; run it again after a change.

| Group | Size |
| --- | --- |
| All code, without tests | ${size(all)} |
| Used by the 3D Json Viewer tab (stays) | ${size([...tab])} |
| Used only by the two hidden tabs | ${size(only)} |
| Reached by no tab in this scan | ${size(unused)} |
| XML code, by file or folder name | ${size(xml)} |

The scan follows fixed import texts only. A file "reached by no tab" may still be loaded by a computed name.

## XML code the 3D Json Viewer tab still uses

${list(stillUsed) || 'None. The eight files it used are now in `enrichment/line-rules/`.'}

## XML code that other code still uses

It goes when the hidden tabs and the code that imports it go.

${list(xml.filter((f) => needed.has(f) && !tab.has(f)))}

## XML code that nothing else uses

These can be deleted together, after the owner's OK.

${list(xml.filter((f) => !needed.has(f))) || 'None. The 126 files listed here before are deleted; git history has them, and so has the repository `3D_Converters` (12 of them in another version).'}

## Used only by the hidden tabs "3D Viewer" and "3D RVM Viewer"

${list(only)}`);
