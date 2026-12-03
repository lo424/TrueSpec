// One command for judges and first-time users: starts the example app (4400) and the dashboard (4317)
// in this terminal, prefixes their output, and stops both on Ctrl+C.
//   npm run demo
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'packages', 'cli', 'dist', 'index.js');
const dashboard = path.join(root, 'apps', 'dashboard', 'dist', 'index.html');

if (!fs.existsSync(cli) || !fs.existsSync(dashboard)) {
  console.error('KiroProof is not built yet. Run:\n  npm install\n  npx playwright install chromium\n  npm run build\nthen "npm run demo" again.');
  process.exit(2);
}

const color = (code, s) => (process.stdout.isTTY ? `\x1b[${code}m${s}\x1b[0m` : s);
const children = [];
let stopping = false;

function start(name, code, args) {
  const child = spawn(process.execPath, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  const tag = color(code, `[${name}]`.padEnd(12));
  const pipe = (stream, out) => {
    let buf = '';
    stream.on('data', (d) => {
      buf += d;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? '';
      for (const l of lines) out.write(`${tag} ${l}\n`);
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on('exit', (c) => {
    if (stopping) return;
    console.error(`${tag} exited with code ${c}. ${c ? 'Is the port already in use by another copy?' : ''}`);
    stop(c ?? 1);
  });
  children.push(child);
}

function stop(code = 0) {
  stopping = true;
  for (const c of children) c.kill();
  process.exit(code);
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

const inUse = (port) =>
  new Promise((resolve) => {
    const s = net.connect({ host: '127.0.0.1', port }, () => (s.destroy(), resolve(true)));
    s.on('error', () => resolve(false));
  });

for (const [name, code, port, args] of [
  ['example', '36', 4400, [path.join(root, 'examples', 'student-dashboard', 'server.mjs')]],
  ['kiroproof', '35', 4317, [cli, 'serve']],
]) {
  if (await inUse(port)) console.log(`${color(code, `[${name}]`.padEnd(12))} port ${port} is already in use — assuming it is already running and reusing it.`);
  else start(name, code, args);
}
if (children.length === 0) process.exit(0);

setTimeout(() => {
  console.log(`
${color('1', 'KiroProof demo is running')}
  Dashboard     http://localhost:4317   → "Open example project" → "Run verification"
  Example app   http://localhost:4400

  Break it on purpose (another terminal):  npm run demo:break   → 3 tests fail
  Restore the correct version:             npm run demo:fix
  Stop: Ctrl+C
`);
}, 1200);
