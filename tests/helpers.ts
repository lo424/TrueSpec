import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const exampleDir = path.join(repoRoot, 'examples', 'student-dashboard');

export function tmpDir(prefix = 'kp-'): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}

/** Copies the example app into a temp dir so tests can break/fix it without touching the repo. */
export function copyExample(variant: 'reference' | 'buggy', port: number): string {
  const dir = tmpDir('kp-example-');
  fs.cpSync(exampleDir, dir, { recursive: true, filter: (src) => !src.includes(`${path.sep}.kiroproof${path.sep}runs`) });
  const store = path.join(dir, 'demo', variant === 'buggy' ? 'store.buggy.js' : 'store.reference.js');
  fs.copyFileSync(store, path.join(dir, 'public', 'js', 'store.js'));
  const cfgPath = path.join(dir, 'kiroproof.config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.baseURL = `http://localhost:${port}`;
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
  return dir;
}

export async function startExample(dir: string, port: number): Promise<ChildProcess> {
  const child = spawn(process.execPath, [path.join(dir, 'server.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try {
      await fetch(`http://localhost:${port}/`);
      return child;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  child.kill();
  throw new Error('example app did not start');
}
