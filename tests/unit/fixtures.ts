import type { RunReport, TestResult } from '@kiroproof/core';

export function testResult(id: string, status: TestResult['status'], extra: Partial<TestResult> = {}): TestResult {
  return { id, name: `Test ${id}`, requirementId: 'REQ-1', status, flaky: false, durationMs: 10, steps: [], attempts: [], evidence: [], console: [], network: [], reproduction: [], scope: 'scope', ...extra };
}

export function report(runId: string, tests: TestResult[], extra: Partial<RunReport> = {}): RunReport {
  return {
    schemaVersion: 1,
    runId,
    trigger: 'test',
    project: { name: 'P', baseURL: 'http://localhost:1' },
    configHash: 'abc',
    selection: { testIds: null },
    startedAt: '2026-12-01T00:00:00.000Z',
    finishedAt: '2026-12-01T00:00:01.000Z',
    durationMs: 1000,
    status: 'failed',
    environment: { kiroproofVersion: '0', node: 'v', platform: 'p', browser: 'chromium', headless: true },
    summary: { total: tests.length, passed: 0, failed: 0, skipped: 0, error: 0, notRun: 0, flaky: 0 },
    coverage: { requirementsTotal: 1, withTests: 1, executed: 1, verified: 0, failed: 1, untested: 0 },
    requirements: [{ id: 'REQ-1', title: 'R', category: 'functional', priority: 'high', status: 'failed', testIds: tests.map((t) => t.id) }],
    tests,
    ...extra,
  };
}
