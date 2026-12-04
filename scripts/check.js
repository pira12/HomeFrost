// Pre-push check (CI runs it too):
//   1. HomeFrost has one npm dependency, the official Anthropic SDK, used only by the assistant (lib/assistant.js).
//      package.json may list nothing else, and other code may only import Node's built-in modules (node:*) and its own files.
//   2. Every JavaScript file must parse.
// `npm run check` runs this and then the test suite.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

let failed = 0;
const fail = (msg) => { failed++; console.error(`✗ ${msg}`); };

// The one allowed package, and the only file that may import it.
const ALLOWED = { name: '@anthropic-ai/sdk', in: path.join('lib', 'assistant.js') };

// ---- 1. one dependency ----
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
for (const key of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies', 'bundledDependencies']) {
  const list = pkg[key];
  if (!list) continue;
  const names = Array.isArray(list) ? list : Object.keys(list);
  const extra = key === 'dependencies' ? names.filter((n) => n !== ALLOWED.name) : names;
  if (extra.length) fail(`package.json lists ${key}: ${extra.join(', ')}. HomeFrost's only npm dependency is ${ALLOWED.name}; see CONTRIBUTING.md.`);
}
const pinned = pkg.dependencies?.[ALLOWED.name];
if (pinned && !/^\d+\.\d+\.\d+$/.test(pinned)) fail(`package.json must pin ${ALLOWED.name} to an exact version (it says "${pinned}")`);
if (pinned && !fs.existsSync('package-lock.json')) fail('package-lock.json is missing: run npm install and commit it');
if (fs.existsSync('package-lock.json')) {
  const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
  // packages the SDK itself pulls in are fine; a second package of HomeFrost's own is not
  const direct = Object.keys(lock.packages?.['']?.dependencies || {}).filter((n) => n !== ALLOWED.name);
  if (direct.length) fail(`package-lock.json lists ${direct.join(', ')}. HomeFrost's only npm dependency is ${ALLOWED.name}.`);
}

const roots = ['server.js', 'lib', 'public/js', 'scripts', 'test'];
const files = [];
const walk = (p) => {
  if (!fs.existsSync(p)) return;
  if (fs.statSync(p).isDirectory()) for (const f of fs.readdirSync(p)) walk(path.join(p, f));
  else if (p.endsWith('.js') || p.endsWith('.mjs')) files.push(p);
};
roots.forEach(walk);

// A bare specifier ('express', '@scope/pkg') would be an npm package. Allowed: 'node:…', './…', '../…', '/…', and the
// Anthropic SDK in lib/assistant.js.
const IMPORT = /(?:^|[\s;])(?:import\s[^'"]*?from\s*|import\s*\(\s*|import\s+|require\s*\(\s*)['"]([^'"]+)['"]/gm;
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(IMPORT)) {
    const spec = m[1];
    if (spec.startsWith('node:') || spec.startsWith('.') || spec.startsWith('/')) continue;
    if (spec === ALLOWED.name && f === ALLOWED.in) continue;
    fail(`${f} imports "${spec}", which is not a Node built-in (use the node: prefix) or a HomeFrost file`);
  }
}

// ---- 2. syntax ----
for (const f of files) {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); }
  catch (e) { fail(`${f}\n${e.stderr.toString().trim()}\n`); }
}

console.log(failed ? `${failed} problem${failed === 1 ? '' : 's'} found` : `✓ only ${ALLOWED.name} from npm, ${files.length} files parse`);
process.exit(failed ? 1 : 0);
