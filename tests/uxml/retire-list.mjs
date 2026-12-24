// Prints docs/RETIRED.md: the code that the app does not use, and the code whose name says XML.
// It follows static imports, dynamic imports and new URL(...) with a fixed text. args: checkout root
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
const root = path.resolve(process.argv.at(-1)), link = /(?:import\s+(?:[^'"()]+?\s+from\s+)?|export\s+[^'"()]+?\s+from\s+|import\s*\(\s*|new\s+URL\(\s*)['"]([^'"]+)['"]/g;
const text = (f) => readFileSync(path.join(root, f), 'utf8'), all = [];
(function scan(dir) { for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) { const f = path.join(dir, e.name); if (['.git', 'node_modules', 'tests'].includes(e.name)) continue; if (e.isDirectory()) scan(f); else if (/\.m?js$/.test(e.name)) all.push(f); } })('');
const reach = (roots, stop = []) => { const seen = new Set(), queue = [...roots]; while (queue.length) { const f = queue.pop(); if (seen.has(f) || stop.includes(f) || !/\.m?js$/.test(f) || !existsSync(path.join(root, f))) continue; seen.add(f); for (const m of text(f).matchAll(link)) { const to = m[1].split('?')[0]; if (to.startsWith('.')) queue.push(path.relative(root, path.resolve(root, path.dirname(f), to))); } } return seen; };
const STARTS = ['core/app.js', 'core/app-standalone-runtime.js', 'tabs/viewer3d-json-tab-renderer.js', 'stage/worker/stage-worker.js'];
const checks = readdirSync(path.join(root, 'tests'), { recursive: true }).map((f) => path.join('tests', f)), app = reach(STARTS), tested = reach(checks);
const lines = (list) => list.reduce((n, f) => n + text(f).split('\n').length, 0), size = (list) => `${list.length} files, ${lines(list)} lines`;
const unused = all.filter((f) => !app.has(f)), used = all.filter((f) => app.has(f)), xml = all.filter((f) => /xml/i.test(f) && !/uxml|TagXml/i.test(f));
const list = (files) => files.sort().map((f) => `- \`${f}\`${tested.has(f) ? ' (a test uses it)' : ''}`).join('\n');
console.log(`# Code the app does not use

UXML is the only exchange format. The tabs "3D Viewer" and "3D RVM Viewer", the code only they used and nearly all XML
code are deleted; git history has them. The files below are left over: no part of the app loads them. Deleting them needs
the owner's OK.
Made by \`node tests/uxml/retire-list.mjs .\`; run it again after a change.

| Group | Size |
| --- | --- |
| All code, without tests | ${size(all)} |
| Used by the app | ${size(used)} |
| Not used by the app | ${size(unused)} |
| Of those, used by a test | ${size(unused.filter((f) => tested.has(f)))} |
| Code whose name says XML | ${size(xml)} |

The scan follows fixed import texts only. Scripts to run by hand, such as those in \`scripts/\`, are listed too.
\`converters/scripts/\` holds Python converters. The worker that ran them in the browser went with the two tabs.
\`styles/debug.css\`, \`styles/print.css\` and \`styles/tables.css\` are not loaded either.

## Code whose name says XML

${list(xml) || 'None.'}

## Not used by the app

${list(unused)}`);
