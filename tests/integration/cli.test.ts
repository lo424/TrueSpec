import fs from 'node:fs';
import path from 'node:path';
import { spawnSync, type ChildProcess } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { copyExample, freePort, repoRoot, startExample, tmpDir } from '../helpers.js';

const cli = path.join(repoRoot, 'packages', 'cli', 'dist', 'index.js');
const run = (args: string[], cwd = repoRoot) => spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' }, timeout: 120_000 });
let proc: ChildProcess, dir: string;

beforeAll(async () => {
  const port = await freePort();
  dir = copyExample('buggy', port);
  proc = await startExample(dir, port);
});
afterAll(() => proc.kill());

describe('kiroproof CLI', () => {
  it('prints help and exits 0', () => {
    const r = run(['--help']);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('kiroproof <command>');
  });

  it('exits 2 for unknown commands and bad flags', () => {
    expect(run(['nope']).status).toBe(2);
    expect(run(['verify', '--bogus']).status).toBe(2);
  });

  it('verify exits 1 with readable failure output when tests fail', () => {
    const r = run(['verify', '-p', dir]);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('KIROPROOF VERIFICATION');
    expect(r.stdout).toContain('Overall result: ✕ FAILED');
    expect(r.stdout).toMatch(/REQ-006 — Persistence/);
    expect(r.stdout).toContain('report.html');
  });

  it('verify --test runs one passing test and exits 0; --json is machine readable', () => {
    const r = run(['verify', '-p', dir, '--test', 'TEST-001', '--json']);
    expect(r.status).toBe(0);
    const rep = JSON.parse(r.stdout);
    expect(rep.summary.passed).toBe(1);
    expect(rep.trigger).toBe('cli');
  });

  it('verify --requirement selects the tests of that requirement; unknown IDs exit 2', () => {
    const r = run(['verify', '-p', dir, '--requirement', 'REQ-010', '--json']);
    expect(r.status).toBe(0);
    const j = JSON.parse(r.stdout);
    expect(j.tests.map((t: { id: string }) => t.id).sort()).toEqual(['TEST-013', 'TEST-014', 'TEST-015']);
    const bad = run(['verify', '-p', dir, '--requirement', 'REQ-999']);
    expect(bad.status).toBe(2);
    expect(bad.stderr).toContain('Unknown requirement(s): REQ-999');
    expect(run(['verify', '-p', dir, '--tag', 'no-such-tag']).status).toBe(2);
  });

  it('report --pdf writes a real PDF; mutate without --yes only previews', () => {
    const pdf = path.join(tmpDir('kp-pdf-'), 'r.pdf');
    const r = run(['report', '-p', dir, '--latest', '--pdf', pdf]);
    expect(r.status).toBe(0);
    expect(fs.readFileSync(pdf).subarray(0, 5).toString()).toBe('%PDF-');
    const before = fs.readFileSync(path.join(dir, 'public', 'js', 'store.js'), 'utf8');
    const m = run(['mutate', '-p', dir, '--file', 'public/js/store.js', '--limit', '3']);
    expect(m.status).toBe(0);
    expect(m.stdout).toContain('Nothing was changed');
    expect(fs.readFileSync(path.join(dir, 'public', 'js', 'store.js'), 'utf8')).toBe(before);
  });

  it('report, requirements, history and compare read stored runs', () => {
    expect(run(['report', '-p', dir]).stdout).toContain('Overall result');
    const reqs = JSON.parse(run(['requirements', '-p', dir, '--json']).stdout);
    expect(reqs.requirements).toHaveLength(10);
    expect(run(['history', '-p', dir]).stdout).toMatch(/RUN-\d{8}/);
    expect(run(['compare', '-p', dir]).status).toBe(0);
  });

  it('init shows the plan without writing unless --yes, and never overwrites', () => {
    const empty = tmpDir();
    const dry = run(['init', '-p', empty]);
    expect(dry.status).toBe(0);
    expect(dry.stdout).toContain('Nothing was written');
    expect(fs.existsSync(path.join(empty, 'kiroproof.config.json'))).toBe(false);
    expect(run(['init', '-p', empty, '--yes']).status).toBe(0);
    expect(fs.existsSync(path.join(empty, 'kiroproof.config.json'))).toBe(true);
    const again = run(['init', '-p', empty, '--yes']);
    expect(again.status).toBe(2);
    expect(again.stderr).toContain('CONFIG_EXISTS');
  });

  it('reports missing and invalid configs with exit code 2 and a hint', () => {
    const empty = tmpDir();
    const r = run(['verify', '-p', empty]);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('CONFIG_NOT_FOUND');
    expect(r.stderr).toContain('kiroproof init');
    fs.writeFileSync(path.join(empty, 'kiroproof.config.json'), JSON.stringify({ name: 'x', baseURL: 'nope' }));
    expect(run(['verify', '-p', empty]).status).toBe(2);
  });

  it('exits 3 when the application is unreachable', async () => {
    const d = copyExample('reference', await freePort());
    const r = run(['verify', '-p', d]);
    expect(r.status).toBe(3);
    expect(r.stdout).toContain('APP_UNREACHABLE');
  });
});
