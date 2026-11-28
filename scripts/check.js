// Pre-push check (CI runs it too):
//   1. HomeFrost has no npm dependencies: package.json may not list any, and code may only import
//      Node's built-in modules (node:*) and its own files.
//   2. Every JavaScript file must parse.
// `npm run check` runs this and then the test suite.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

let failed = 0;
const fail = (msg) => { failed++; console.error(`✗ ${msg}`); };

// ---- 1. zero dependencies ----
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
for (const key of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies', 'bundledDependencies']) {
  const list = pkg[key];
  if (list && (Array.isArray(list) ? list.length : Object.keys(list).length)) {
    fail(`package.json lists ${key}: ${Object.keys(list).join(', ')}. HomeFrost has no npm dependencies; see CONTRIBUTING.md.`);
  }
}
if (fs.existsSync('package-lock.json') && Object.keys(JSON.parse(fs.readFileSync('package-lock.json', 'utf8')).packages || {}).some((k) => k)) {
  fail('package-lock.json lists packages. HomeFrost has no npm dependencies.');
}

const roots = ['server.js', 'lib', 'public/js', 'scripts', 'test'];
const files = [];
const walk = (p) => {
  if (!fs.existsSync(p)) return;
  if (fs.statSync(p).isDirectory()) for (const f of fs.readdirSync(p)) walk(path.join(p, f));
  else if (p.endsWith('.js') || p.endsWith('.mjs')) files.push(p);
};
roots.forEach(walk);

// A bare specifier ('express', '@scope/pkg') would be an npm package. Allowed: 'node:…', './…', '../…', '/…'.
const IMPORT = /(?:^|[\s;])(?:import\s[^'"]*?from\s*|import\s*\(\s*|import\s+|require\s*\(\s*)['"]([^'"]+)['"]/gm;
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(IMPORT)) {
    const spec = m[1];
    if (spec.startsWith('node:') || spec.startsWith('.') || spec.startsWith('/')) continue;
    fail(`${f} imports "${spec}", which is not a Node built-in (use the node: prefix) or a HomeFrost file`);
  }
}

// ---- 2. syntax ----
for (const f of files) {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); }
  catch (e) { fail(`${f}\n${e.stderr.toString().trim()}\n`); }
}

console.log(failed ? `${failed} problem${failed === 1 ? '' : 's'} found` : `✓ no npm dependencies, ${files.length} files parse`);
process.exit(failed ? 1 : 0);
