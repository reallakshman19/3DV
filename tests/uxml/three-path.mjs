// The repo has no node_modules. This lets node find three.js in THREE_PACKAGE_ROOT: node --import ./tests/uxml/three-path.mjs ...
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
const root = process.env.THREE_PACKAGE_ROOT;
if (!root) throw new Error('Set THREE_PACKAGE_ROOT to an unpacked three@0.160.1');
const at = (path) => ({ url: pathToFileURL(`${root}/${path}`).href, format: 'module', shortCircuit: true });
registerHooks({ resolve: (name, context, next) => (name === 'three' ? at('build/three.module.js') : name.startsWith('three/addons/') ? at(`examples/jsm/${name.slice(13)}`) : next(name, context)) });
