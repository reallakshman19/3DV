// Looks in the given files for line names, tags and references of the benchmark. Prints file names and counts only.
// args: benchmark JSON, then files or folders
import { readFileSync, readdirSync, statSync } from 'node:fs';
const [bench, ...paths] = process.argv.slice(2), words = new Set();
for (const branch of JSON.parse(readFileSync(bench, 'utf8'))) for (const item of [branch, ...branch.children]) {
  for (const text of [item.name, item.attributes?.NAME, item.attributes?.REF, item.attributes?.CREF, item.attributes?.HREF, item.attributes?.TREF]) for (const word of String(text || '').split(/[\s/"=]+/).flatMap((w) => [w, ...w.split('-')])) if (word.length >= 6 && /\d{3}/.test(word)) words.add(word.toLowerCase());
}
const files = paths.flatMap(function list(f) { return statSync(f).isDirectory() ? readdirSync(f).flatMap((n) => list(`${f}/${n}`)) : [f]; });
let found = 0;
for (const file of files.filter((f) => !/\.(png|rvm)$/.test(f))) { const text = readFileSync(file, 'utf8').toLowerCase(), hits = [...words].filter((w) => text.includes(w)).length; if (hits) { found += 1; console.log('NAMES FOUND', file, hits); } }
console.log(found ? 'FAIL: do not commit these files' : `PASS ${files.length} files hold no names from the benchmark`); process.exitCode = found ? 1 : 0;
