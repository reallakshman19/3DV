// Rebuilds attribute text from the staged benchmark, runs the generator on it and counts pipes laid through parts.
// The text is rebuilt, not the original file. args: checkout root, benchmark JSON
import { readFileSync } from 'node:fs';
const [root, file] = process.argv.slice(-2), tree = JSON.parse(readFileSync(file, 'utf8'));
const { parseRmssAttributes } = await import(`${root}/converters/rmss-attribute-parser.js`), { isPipeThroughPart, completeStagedTree } = await import(`${root}/stage/uxml/StagedRoute.js`);
const isAuto = (c) => c.attributes?.AUTO_GENERATED_PIPE === 'true', value = (v) => (v && typeof v === 'object' && 'x' in v ? `E ${v.x}mm N ${v.y}mm U ${v.z}mm` : String(v));
const block = (id, a) => ['NEW ' + id, ...Object.entries(a).filter(([, v]) => v != null).map(([k, v]) => `${k}:= ${value(v)}`), 'END'].join('\n');
const text = tree.flatMap((b) => [block(b.name, { ...b.attributes, TYPE: 'BRAN', NAME: b.name }), ...b.children.filter((c) => !isAuto(c)).map((c) => block(c.attributes.REF || c.attributes.NAME || c.name, c.attributes))]).join('\n');
const made = parseRmssAttributes(text, { topologyMethod: 'topology_legacy', routeThroughInstEnabled: false });
const count = (t) => ({ branches: t.length, parts: t.reduce((n, b) => n + b.children.filter((c) => !isAuto(c)).length, 0), generatedPipes: t.reduce((n, b) => n + b.children.filter(isAuto).length, 0), throughParts: t.reduce((n, b) => n + b.children.filter((c) => isPipeThroughPart(c, b.children)).length, 0) });
const ends = (t) => new Set(t.flatMap((b) => b.children.filter(isAuto).map((c) => JSON.stringify([b.name, c.attributes.APOS, c.attributes.LPOS]))));
const before = ends(tree), after = ends(made), cleaned = ends(completeStagedTree(tree));
console.log('benchmark file', count(tree)); console.log('generator now ', count(made));
console.log('pipes gone', [...before].filter((k) => !after.has(k)).length, 'pipes new', [...after].filter((k) => !before.has(k)).length, 'same pipes as the rule in the viewer', after.size === cleaned.size && [...after].every((k) => cleaned.has(k)));
