// Pre-push check (there is no hosted CI): every JavaScript file must parse.
// `npm run check` runs this and then the test suite.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const roots = ['server.js', 'lib', 'public/js', 'scripts', 'test'];
const files = [];
const walk = (p) => {
  if (!fs.existsSync(p)) return;
  if (fs.statSync(p).isDirectory()) for (const f of fs.readdirSync(p)) walk(path.join(p, f));
  else if (p.endsWith('.js') || p.endsWith('.mjs')) files.push(p);
};
roots.forEach(walk);
let failed = 0;
for (const f of files) {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); }
  catch (e) { failed++; console.error(`✗ ${f}\n${e.stderr.toString().trim()}\n`); }
}
console.log(failed ? `${failed} of ${files.length} files have syntax errors` : `✓ ${files.length} files parse`);
process.exit(failed ? 1 : 0);
