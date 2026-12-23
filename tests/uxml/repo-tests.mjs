// Runs every test in tests/ (4 at a time, 50 s each) and prints the ones that fail. args: none. Needs THREE_PACKAGE_ROOT.
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
const files = readdirSync('tests').filter((f) => /\.test\.m?js$/.test(f)).sort(), failed = [], hook = ['--import', './tests/uxml/three-path.mjs'];
const run = (args) => new Promise((done) => spawn(process.execPath, args, { stdio: 'ignore', timeout: 50000 }).on('exit', (code) => done(code === 0)));
const queue = [...files];
await Promise.all([1, 2, 3, 4].map(async () => { while (queue.length) { const file = `tests/${queue.shift()}`; if (!(await run([...hook, '--experimental-default-type=module', file])) && !(await run([...hook, file]))) failed.push(file); } }));
console.log(`${files.length} test files, ${failed.length} fail\n${failed.sort().join('\n')}`);
