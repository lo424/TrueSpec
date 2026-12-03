import { describe, expect, it } from 'vitest';
import { coverageOf, criteriaStatus, overallStatus, requirementStatus, summarizeTests } from '@kiroproof/core';

describe('status aggregation', () => {
  it('counts each status separately and never folds skipped/not-run into passed', () => {
    const s = summarizeTests([{ status: 'passed', flaky: false }, { status: 'skipped', flaky: false }, { status: 'not-run', flaky: false }, { status: 'passed', flaky: true }]);
    expect(s).toMatchObject({ total: 4, passed: 2, skipped: 1, notRun: 1, failed: 0, flaky: 1 });
  });

  it('computes overall status with the documented precedence', () => {
    const s = summarizeTests([{ status: 'passed', flaky: false }, { status: 'failed', flaky: false }]);
    expect(overallStatus(s, {})).toBe('failed');
    expect(overallStatus(s, { cancelled: true })).toBe('cancelled');
    expect(overallStatus(s, { runError: { code: 'APP_UNREACHABLE', message: 'x' } })).toBe('error');
    expect(overallStatus(summarizeTests([{ status: 'passed', flaky: false }]), {})).toBe('passed');
  });

  it('treats a run where nothing executed as an error, not a pass', () => {
    expect(overallStatus(summarizeTests([{ status: 'skipped', flaky: false }]), {})).toBe('error');
    expect(overallStatus(summarizeTests([]), {})).toBe('error');
  });

  it('verifies a requirement only when all its tests passed', () => {
    expect(requirementStatus([])).toBe('untested');
    expect(requirementStatus(['passed', 'passed'])).toBe('verified');
    expect(requirementStatus(['passed', 'failed'])).toBe('failed');
    expect(requirementStatus(['passed', 'skipped'])).toBe('not-run');
    expect(requirementStatus(['not-run'])).toBe('not-run');
    expect(requirementStatus(['error'])).toBe('failed');
  });

  it('reports coverage without claiming correctness', () => {
    const c = coverageOf(
      [{ status: 'verified', testIds: ['A'] }, { status: 'failed', testIds: ['B'] }, { status: 'untested', testIds: [] }, { status: 'not-run', testIds: ['C'] }],
      [{ id: 'A', status: 'passed' }, { id: 'B', status: 'failed' }, { id: 'C', status: 'skipped' }],
    );
    expect(c).toEqual({ requirementsTotal: 4, withTests: 3, executed: 2, verified: 1, failed: 1, untested: 1 });
  });
});

describe('criteriaStatus', () => {
  const criteria = ['empty title rejected', 'whitespace title rejected', 'very long title rejected'];
  const tests = [
    { id: 'T1', criteria: [1] },
    { id: 'T2', criteria: [2] },
    { id: 'T3', criteria: [2] },
    { id: 'T4' },
  ];

  it('marks a criterion no test claims as untested, regardless of other results', () => {
    const r = criteriaStatus(criteria, tests, () => 'passed');
    expect(r.map((c) => c.status)).toEqual(['verified', 'verified', 'untested']);
    expect(r[2]!.testIds).toEqual([]);
  });

  it('fails a criterion when any covering test fails, and numbers are 1-based', () => {
    const st: Record<string, 'passed' | 'failed'> = { T1: 'passed', T2: 'passed', T3: 'failed' };
    const r = criteriaStatus(criteria, tests, (id) => st[id]);
    expect(r[0]).toMatchObject({ number: 1, status: 'verified', testIds: ['T1'] });
    expect(r[1]).toMatchObject({ number: 2, status: 'failed', testIds: ['T2', 'T3'] });
  });

  it('never reports skipped or not-run coverage as verified', () => {
    expect(criteriaStatus(criteria, tests, (id) => (id === 'T1' ? 'skipped' : undefined)).map((c) => c.status)).toEqual(['not-run', 'not-run', 'untested']);
    const partial = criteriaStatus(criteria, tests, (id) => (id === 'T2' ? 'passed' : undefined));
    expect(partial[1]!.status).toBe('not-run');
  });
});
