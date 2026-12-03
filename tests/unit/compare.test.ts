import { describe, expect, it } from 'vitest';
import { compareRuns } from '@kiroproof/core';
import { report, testResult } from './fixtures.js';

describe('run comparison', () => {
  const before = report('RUN-20261201-000000-aaaa', [testResult('T1', 'failed'), testResult('T2', 'passed'), testResult('T3', 'passed'), testResult('T4', 'passed')]);
  const after = report('RUN-20261201-000100-bbbb', [testResult('T1', 'passed'), testResult('T2', 'failed'), testResult('T3', 'passed'), testResult('T5', 'passed')], {
    requirements: [{ id: 'REQ-1', title: 'R', category: 'functional', priority: 'high', status: 'verified', testIds: ['T1'] }],
  });

  it('classifies newly passing, newly failing, unchanged, added and removed tests', () => {
    const c = compareRuns(before, after);
    expect(c.newlyPassing.map((x) => x.testId)).toEqual(['T1']);
    expect(c.newlyFailing.map((x) => x.testId)).toEqual(['T2']);
    expect(c.unchanged.map((x) => x.testId)).toEqual(['T3']);
    expect(c.added.map((x) => x.testId)).toEqual(['T5']);
    expect(c.removed.map((x) => x.testId)).toEqual(['T4']);
    expect(c.requirementChanges).toEqual([{ requirementId: 'REQ-1', title: 'R', before: 'failed', after: 'verified' }]);
    expect(c.sameConfig).toBe(true);
  });

  it('warns when configurations differ instead of pretending they are identical', () => {
    const c = compareRuns(before, { ...after, configHash: 'different' });
    expect(c.sameConfig).toBe(false);
    expect(c.warnings[0]).toMatch(/configuration changed/);
  });
});
