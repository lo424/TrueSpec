import fs from 'node:fs';
import path from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listRuns, readReport, updateConfig } from '@truespec/core';
import { runVerification, type RunEvent } from '@truespec/verification-engine';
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
    // The example keeps two AI-drafted tests for REQ-006: saved as skipped drafts, never counted as passed.
    expect(r.tests.filter((t) => t.id.startsWith('REQ-006-AI-')).map((t) => t.status)).toEqual(['skipped', 'skipped']);
    expect(r.summary).toMatchObject({ total: 19, passed: 17, failed: 0, error: 0, skipped: 2, notRun: 0 });
    expect(r.coverage).toMatchObject({ requirementsTotal: 10, withTests: 10, verified: 9, untested: 0 });
    const dir = path.join(refDir, '.truespec', 'runs', r.runId);
    for (const f of ['report.json', 'summary.json', 'report.html', 'logs/run.log']) expect(fs.existsSync(path.join(dir, f))).toBe(true);
    expect(readReport(refDir, r.runId).status).toBe('passed');
    // Progress comes from real events, in order.
    expect(events[0]!.type).toBe('run-started');
    expect(events.filter((e) => e.type === 'test-finished')).toHaveLength(19);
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
    expect(fs.statSync(path.join(bugDir, '.truespec', 'runs', r.runId, shot.path)).size).toBeGreaterThan(1000);
    expect(t7.evidence.some((e) => e.type === 'trace')).toBe(true);
    expect(t7.reproduction.at(-1)).toBe('Re-run just this test: truespec verify --test TEST-007');
    expect(t7.scope).toMatch(/does not prove server-side/);
    // Other tests still ran (failure isolation).
    expect(r.summary.passed).toBe(14);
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
    expect(r.summary.notRun).toBe(19);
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
    expect(r.summary.notRun).toBe(17);
  });

  it('reports skipped and destructive tests as skipped, and masks secret values', async () => {
    process.env.TRUESPEC_TEST_SECRET = 'super-secret-value-123';
    updateConfig(refDir, (raw) => {
      const reqs = raw.requirements as { id: string; tests: unknown[] }[];
      reqs[0]!.tests.push(
        { id: 'SKIP-1', name: 'skipped', skip: 'not ready', steps: [{ action: 'navigate', path: '/' }] },
        { id: 'DESTROY-1', name: 'destructive', destructive: true, steps: [{ action: 'navigate', path: '/' }] },
        { id: 'SECRET-1', name: 'secret', steps: [{ action: 'navigate', path: '/' }, { action: 'fill', target: { label: 'Title', exact: true }, value: { env: 'TRUESPEC_TEST_SECRET' } }, { action: 'expectVisible', target: '#does-not-exist', timeout: 300 }] },
      );
    });
    const r = await runVerification({ projectDir: refDir, testIds: ['SKIP-1', 'DESTROY-1', 'SECRET-1'], trigger: 'test' });
    expect(r.tests.find((t) => t.id === 'SKIP-1')!.status).toBe('skipped');
    expect(r.tests.find((t) => t.id === 'DESTROY-1')!.skipReason).toMatch(/allowDestructive/);
    const secret = r.tests.find((t) => t.id === 'SECRET-1')!;
    expect(secret.status).toBe('failed');
    expect(secret.evidence.some((e) => e.type === 'trace')).toBe(false); // traces disabled when secrets are typed
    const dir = path.join(refDir, '.truespec', 'runs', r.runId);
    for (const f of ['report.json', 'report.html', 'logs/run.log']) expect(fs.readFileSync(path.join(dir, f), 'utf8')).not.toContain('super-secret-value-123');
  });

  it('runs attribute, viewport, drag, HTTP and performance steps — and fails them when the expectation is false', async () => {
    const btn = { role: 'button', name: 'Add assignment' };
    updateConfig(refDir, (raw) => {
      const reqs = raw.requirements as { id: string; tests: unknown[] }[];
      reqs[0]!.tests.push(
        { id: 'NEW-PASS', name: 'new steps pass', steps: [
          { action: 'setViewport', width: 390, height: 844 },
          { action: 'navigate', path: '/' },
          { action: 'expectAttribute', target: { label: 'Title', exact: true }, name: 'autocomplete', value: 'off' },
          { action: 'expectAttribute', target: btn, name: 'disabled', present: false },
          { action: 'drag', target: 'body', from: { x: 0.1, y: 0.1 }, to: { x: 0.9, y: 0.2 } },
          { action: 'request', path: '/', expectBodyContains: 'Assignments' },
          { action: 'request', path: '/js/no-such-file.js', expectStatus: 404 },
          { action: 'expectPerformance', maxLoadMs: 30_000, maxCls: 1 },
        ] },
        { id: 'ATTR-FAIL', name: 'attribute mismatch', steps: [{ action: 'navigate', path: '/' }, { action: 'expectAttribute', target: { label: 'Title', exact: true }, name: 'autocomplete', value: 'on', timeout: 300 }] },
        { id: 'HTTP-FAIL', name: 'wrong status', steps: [{ action: 'request', path: '/js/no-such-file.js' }] },
        { id: 'PERF-FAIL', name: 'impossible budget', steps: [{ action: 'navigate', path: '/' }, { action: 'expectPerformance', maxLoadMs: 1 }] },
      );
    });
    const r = await runVerification({ projectDir: refDir, testIds: ['NEW-PASS', 'ATTR-FAIL', 'HTTP-FAIL', 'PERF-FAIL'], trigger: 'test' });
    const t = (id: string) => r.tests.find((x) => x.id === id)!;
    expect(t('NEW-PASS').failure).toBeUndefined();
    expect(t('NEW-PASS').status).toBe('passed');
    expect(t('NEW-PASS').steps.map((s) => s.summary)).toContain('set viewport to 390×844');
    const perf = t('NEW-PASS').performance!;
    expect(perf.loadMs).toBeGreaterThan(0);
    expect(perf.url).toMatch(/^http:\/\/localhost:\d+\/$/);
    expect(t('ATTR-FAIL').status).toBe('failed');
    expect(t('ATTR-FAIL').failure).toMatchObject({ expected: 'autocomplete="on"', actual: 'autocomplete="off"' });
    expect(t('HTTP-FAIL').failure).toMatchObject({ expected: 'HTTP 2xx', actual: 'HTTP 404' });
    expect(t('PERF-FAIL').status).toBe('failed');
    expect(t('PERF-FAIL').failure!.expected).toBe('load ≤ 1 ms');
    expect(t('PERF-FAIL').failure!.actual).toMatch(/^load = \d+ ms$/);
  });

  it('rejects request steps that leave the application origin', async () => {
    const { stepSchema } = await import('@truespec/core');
    expect(stepSchema.safeParse({ action: 'request', path: 'https://evil.example/x' }).success).toBe(false);
    expect(stepSchema.safeParse({ action: 'request', path: '//evil.example/x' }).success).toBe(false);
    expect(stepSchema.safeParse({ action: 'expectPerformance' }).success).toBe(false);
    expect(stepSchema.safeParse({ action: 'drag', target: '#cv', from: { x: 2, y: 0 }, to: { x: 1, y: 1 } }).success).toBe(false);
  });

  it('visual baselines: first run creates, then matches, detects a change with a diff image, and accepts it on update', async () => {
    const setSteps = (steps: unknown[]) => updateConfig(refDir, (raw) => {
      const reqs = raw.requirements as { id: string; tests: { id: string; steps: unknown[] }[] }[];
      const t = reqs[0]!.tests.find((x) => x.id === 'VIS-1');
      if (t) t.steps = steps;
      else reqs[0]!.tests.push({ id: 'VIS-1', name: 'visual', steps } as never);
    });
    const shot = { action: 'expectScreenshot', name: 'form', target: '.panel', maxDiffRatio: 0.001 };
    setSteps([{ action: 'navigate', path: '/' }, shot]);
    const run = (update = false) => runVerification({ projectDir: refDir, testIds: ['VIS-1'], trigger: 'test', ...(update ? { updateBaselines: true } : {}) }).then((r) => r.tests[0]!);
    const first = await run();
    expect(first.status).toBe('passed');
    expect(first.visual![0]).toMatchObject({ status: 'created', baseline: '.truespec/baselines/chromium/VIS-1-form.png' });
    expect(fs.existsSync(path.join(refDir, '.truespec', 'baselines', 'chromium', 'VIS-1-form.png'))).toBe(true);
    expect((await run()).visual![0]!.status).toBe('matched');
    setSteps([{ action: 'navigate', path: '/' }, { action: 'fill', target: { label: 'Title', exact: true }, value: 'Visual change' }, shot]);
    const changed = await run();
    expect(changed.status).toBe('failed');
    expect(changed.visual![0]!.status).toBe('changed');
    expect(changed.visual![0]!.diffRatio).toBeGreaterThan(0.001);
    expect(changed.evidence.some((e) => e.path.endsWith('VIS-1-form-diff.png'))).toBe(true);
    expect((await run(true)).visual![0]!.status).toBe('updated');
    expect((await run()).status).toBe('passed');
  });

  it('suggests (never applies) a replacement locator when the target is gone', async () => {
    updateConfig(refDir, (raw) => {
      const reqs = raw.requirements as { id: string; tests: unknown[] }[];
      reqs[0]!.tests.push({ id: 'HEAL-1', name: 'renamed button', steps: [{ action: 'navigate', path: '/' }, { action: 'click', target: { role: 'button', name: 'Add assigment' }, timeout: 500 }] });
    });
    const r = await runVerification({ projectDir: refDir, testIds: ['HEAL-1'], trigger: 'test' });
    const f = r.tests[0]!.failure!;
    expect(r.tests[0]!.status).toBe('failed');
    expect(f.suggestedLocators![0]).toMatchObject({ locator: { role: 'button', name: 'Add assignment' }, found: 'button "Add assignment"' });
    // The config itself is untouched.
    expect(fs.readFileSync(path.join(refDir, 'truespec.config.json'), 'utf8')).toContain('Add assigment');
  });
});
