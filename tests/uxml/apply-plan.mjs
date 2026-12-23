// Writes the code blocks of the plan into a checkout. args: plan file, checkout root, then the names to write.
// A FILE block replaces the whole file. An EDIT block replaces text that must occur exactly once. A TOOL block is
// written to tests/uxml/. If one block does not fit, nothing at all is written.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const [planFile, root, ...names] = process.argv.slice(2), plan = readFileSync(planFile, 'utf8'), out = new Map(), faults = [];
for (const name of names) {
  const blocks = [...plan.matchAll(/```(?:js|edit)\n\/\/ (FILE|EDIT|TOOL): (\S+)\n([\s\S]*?)\n```/g)].filter((m) => m[2] === name);
  if (blocks.length !== 1) { faults.push(`${name}: ${blocks.length} blocks in the plan, 1 expected`); continue; }
  const [, kind, , body] = blocks[0], target = path.join(root, kind === 'TOOL' ? `tests/uxml/${name}` : name);
  if (kind !== 'EDIT') { out.set(target, `${body}\n`); continue; }
  if (!existsSync(target)) { faults.push(`${name}: the file to edit does not exist`); continue; }
  let text = readFileSync(target, 'utf8');
  for (const [, find, put] of body.matchAll(/<<<<\n([\s\S]*?)\n====\n([\s\S]*?)\n>>>>/g)) {
    const count = text.split(find).length - 1;
    if (count !== 1) { faults.push(`${name}: this text occurs ${count} times, 1 expected: ${find.slice(0, 100)}`); continue; }
    text = text.replace(find, () => put);
  }
  out.set(target, text);
}
if (faults.length || !names.length) { console.log(`NOTHING WRITTEN\n${faults.join('\n') || 'no names given'}`); process.exit(1); }
for (const [target, text] of out) { mkdirSync(path.dirname(target), { recursive: true }); writeFileSync(target, text); console.log('written', target); }
