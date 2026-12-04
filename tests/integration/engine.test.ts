import fs from 'node:fs';
import path from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listRuns, readReport, updateConfig } from '@kiroproof/core';
import { runVerification, type RunEvent } from '@kiroproof/verification-engine';
import { copyExample, freePort, startExample } from '../helpers.js';

let refPort: number, bugPort: number;
let refDir: string, bugDir: string;
const procs: ChildProcess[] = [];

beforeAll(async () => {
  refPort = await freePort();
  bugPort = await freePort();
  refDir = copyExample('reference', refPort);
  bugDir = copyExample('buggy', bugPort);
  procs.push(await startExample(refDir, refPort), await startExample(bugDir, bugPort));
});
afterAll(() => procs.forEach((p) => p.kill()));

describe('verification engine against the example app', () => {
  it('passes every test against the correct implementation and writes all artifacts', async () => {
    const events: RunEvent[] = [];
    const r = await runVerification({ projectDir: refDir, trigger: 'test', onEvent: (e) => events.push(e) });
    expect(r.status).toBe('passed');
    expect(r.summary).toMatchObject({ total: 15, passed: 15, failed: 0, error: 0, skipped: 0, notRun: 0 });
    expect(r.coverage).toMatchObject({ requirementsTotal: 10, withTests: 10, verified: 10, untested: 0 });
    const dir = path.join(refDir, '.kiroproof', 'runs', r.runId);
    for (const f of ['report.json', 'summary.json', 'report.html', 'logs/run.log']) expect(fs.existsSync(path.join(dir, f))).toBe(true);
    expect(readReport(refDir, r.runId).status).toBe('passed');
    // Progress comes from real events, in order.
    expect(events[0]!.type).toBe('run-started');
    expect(events.filter((e) => e.type === 'test-finished')).toHaveLength(15);
    expect(events.at(-1)!.type).toBe('run-finished');
    // Accessibility evidence recorded.
    expect(r.tests.find((t) => t.id === 'TEST-011')!.accessibility).toBeDefined();
  });

  it('detects the intentional bugs with evidence (screenshot, trace, expected vs actual, reproduction)', async () => {
    const r = await runVerification({ projectDir: bugDir, trigger: 'test', label: 'broken demo' });
    expect(r.status).toBe('failed');
    const failed = r.tests.filter((t) => t.status === 'failed').map((t) => t.id).sort();
    expect(failed).toEqual(['TEST-003', 'TEST-007', 'TEST-008']);
    expect(r.requirements.filter((q) => q.status === 'failed').map((q) => q.id).sort()).toEqual(['REQ-002', 'REQ-006']);
    const t7 = r.tests.find((t) => t.id === 'TEST-007')!;
    expect(t7.failure).toMatchObject({ action: 'expectVisible', kind: 'assertion', actual: 'no matching element on the page' });
    expect(t7.failure!.expected).toContain('Genetics Worksheet');
    expect(t7.steps.find((s) => s.action === 'reload')!.status).toBe('passed');
    const shot = t7.evidence.find((e) => e.type === 'screenshot')!;
    expect(fs.statSync(path.join(bugDir, '.kiroproof', 'runs', r.runId, shot.path)).size).toBeGreaterThan(1000);
    expect(t7.evidence.some((e) => e.type === 'trace')).toBe(true);
    expect(t7.reproduction.at(-1)).toBe('Re-run just this test: kiroproof verify --test TEST-007');
    expect(t7.scope).toMatch(/does not prove server-side/);
    // Other tests still ran (failure isolation).
    expect(r.summary.passed).toBe(12);
  });

  it('runs only selected tests and reports other requirements as not-run', async () => {
    const r = await runVerification({ projectDir: refDir, testIds: ['TEST-001'], trigger: 'test' });
    expect(r.tests.map((t) => t.id)).toEqual(['TEST-001']);
    expect(r.requirements.find((q) => q.id === 'REQ-002')!.status).toBe('not-run');
  });

  it('rejects unknown test IDs before creating a run', async () => {
    const before = listRuns(refDir).length;
    await expect(runVerification({ projectDir: refDir, testIds: ['NOPE'], trigger: 'test' })).rejects.toThrow(/Unknown test/);
    expect(listRuns(refDir).length).toBe(before);
  });

  it('records an error run (never a pass) when the app is unreachable', async () => {
    const dir = copyExample('reference', await freePort()); // nothing listening on this port
    const r = await runVerification({ projectDir: dir, trigger: 'test' });
    expect(r.status).toBe('error');
    expect(r.runError!.code).toBe('APP_UNREACHABLE');
    expect(r.runError!.hint).toMatch(/Start your application/);
    expect(r.summary.notRun).toBe(15);
    expect(r.summary.passed).toBe(0);
  });

  it('supports cancellation: unfinished tests are not-run and the run is cancelled', async () => {
    const ctrl = new AbortController();
    const r = await runVerification({
      projectDir: refDir,
      trigger: 'test',
      signal: ctrl.signal,
      onEvent: (e) => {
        if (e.type === 'test-finished' && e.completed === 2) ctrl.abort();
      },
    });
    expect(r.status).toBe('cancelled');
    expect(r.summary.passed).toBe(2);
    expect(r.summary.notRun).toBe(13);
  });

  it('reports skipped and destructive tests as skipped, and masks secret values', async () => {
    process.env.KIROPROOF_TEST_SECRET = 'super-secret-value-123';
    updateConfig(refDir, (raw) => {
      const reqs = raw.requirements as { id: string; tests: unknown[] }[];
      reqs[0]!.tests.push(
        { id: 'SKIP-1', name: 'skipped', skip: 'not ready', steps: [{ action: 'navigate', path: '/' }] },
        { id: 'DESTROY-1', name: 'destructive', destructive: true, steps: [{ action: 'navigate', path: '/' }] },
        { id: 'SECRET-1', name: 'secret', steps: [{ action: 'navigate', path: '/' }, { action: 'fill', target: { label: 'Title', exact: true }, value: { env: 'KIROPROOF_TEST_SECRET' } }, { action: 'expectVisible', target: '#does-not-exist', timeout: 300 }] },
      );
    });
    const r = await runVerification({ projectDir: refDir, testIds: ['SKIP-1', 'DESTROY-1', 'SECRET-1'], trigger: 'test' });
    expect(r.tests.find((t) => t.id === 'SKIP-1')!.status).toBe('skipped');
    expect(r.tests.find((t) => t.id === 'DESTROY-1')!.skipReason).toMatch(/allowDestructive/);
    const secret = r.tests.find((t) => t.id === 'SECRET-1')!;
    expect(secret.status).toBe('failed');
    expect(secret.evidence.some((e) => e.type === 'trace')).toBe(false); // traces disabled when secrets are typed
    const dir = path.join(refDir, '.kiroproof', 'runs', r.runId);
    for (const f of ['report.json', 'report.html', 'logs/run.log']) expect(fs.readFileSync(path.join(dir, f), 'utf8')).not.toContain('super-secret-value-123');
  });
});
