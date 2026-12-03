import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { compareRuns } from '@kiroproof/core';
import { report, testResult } from '../fixtures.js';

describe('compareRuns() properties', () => {
  /**
   * Property: Validates KP-8.4 — Output is deterministic given same inputs.
   * Invariant: `compareRuns(r1, r2) === compareRuns(r1, r2)` (structural equality).
   * Generating runs with various test statuses and verifying deterministic output.
   */
  it('produces deterministic output given identical inputs', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            testId: fc.string().filter((s) => s.length > 0 && !s.includes('/')),
            status: fc.oneof(
              fc.constant('passed' as const),
              fc.constant('failed' as const),
              fc.constant('skipped' as const),
              fc.constant('error' as const),
              fc.constant('not-run' as const),
            ),
          }),
          { maxLength: 20 },
        ),
        (testSpecs) => {
          const tests = testSpecs.map((spec, idx) =>
            testResult(spec.testId || `T${idx}`, spec.status),
          );

          const run = report('RUN-20261201-000000-aaaa', tests);

          // Call compareRuns twice with identical inputs
          const result1 = compareRuns(run, run);
          const result2 = compareRuns(run, run);

          // Results must be structurally identical
          expect(JSON.stringify(result1)).toEqual(JSON.stringify(result2));
        },
      ),
    );
  });

  /**
   * Property: Comparing a run with itself always produces empty change lists.
   */
  it('comparing a run with itself produces no changes', () => {
    fc.assert(
      fc.property(
        fc.array(fc.oneof(fc.constant('passed' as const), fc.constant('failed' as const)), {
          maxLength: 10,
        }),
        (statuses) => {
          const tests = statuses.map((status, idx) =>
            testResult(`T${idx}`, status),
          );
          const run = report('RUN-20261201-000000-aaaa', tests);

          const comparison = compareRuns(run, run);

          expect(comparison.newlyPassing).toHaveLength(0);
          expect(comparison.newlyFailing).toHaveLength(0);
          expect(comparison.added).toHaveLength(0);
          expect(comparison.removed).toHaveLength(0);
          expect(comparison.unchanged).toHaveLength(tests.length);
        },
      ),
    );
  });

  /**
   * Property: All tests from both runs are accounted for in the comparison output.
   * Either in unchanged, changed, added, or removed categories.
   */
  it('accounts for all tests in one of the five categories', () => {
    fc.assert(
      fc.property(
        fc.tuple(
          fc.array(fc.oneof(fc.constant('passed' as const), fc.constant('failed' as const)), {
            maxLength: 10,
          }),
          fc.array(fc.oneof(fc.constant('passed' as const), fc.constant('failed' as const)), {
            maxLength: 10,
          }),
        ),
        ([beforeStatuses, afterStatuses]) => {
          const beforeTests = beforeStatuses.map((status, idx) =>
            testResult(`T${idx}`, status),
          );
          const afterTests = afterStatuses.map((status, idx) =>
            testResult(`T${idx}`, status),
          );

          const before = report('RUN-20261201-000000-aaaa', beforeTests);
          const after = report('RUN-20261201-000100-bbbb', afterTests);

          const comparison = compareRuns(before, after);

          const totalAccounted =
            comparison.newlyPassing.length +
            comparison.newlyFailing.length +
            comparison.unchanged.length +
            comparison.otherChanges.length +
            comparison.added.length +
            comparison.removed.length;

          // Total should equal the union of tests from both runs
          const allTestIds = new Set([
            ...before.tests.map((t) => t.id),
            ...after.tests.map((t) => t.id),
          ]);
          expect(totalAccounted).toBe(allTestIds.size);
        },
      ),
    );
  });

  /**
   * Property: Config hash changes are detected and reported.
   */
  it('detects config hash changes', () => {
    fc.assert(
      fc.property(fc.string().filter((s) => s.length > 0 && s.length < 50), (hash1) => {
        const tests = [testResult('T1', 'passed')];
        const run1 = report('RUN-20261201-000000-aaaa', tests, { configHash: hash1 });
        const run2 = report('RUN-20261201-000100-bbbb', tests, { configHash: `${hash1}_changed` });

        const comparison = compareRuns(run1, run2);

        expect(comparison.sameConfig).toBe(false);
        expect(comparison.warnings.some((w) => w.includes('configuration'))).toBe(true);
      }),
    );
  });

  /**
   * Property: Newly passing tests are classified when status changes from failed to passed.
   */
  it('classifies newly passing tests correctly', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.constant('failed' as const),
          fc.constant('error' as const),
          fc.constant('skipped' as const),
        ),
        (priorStatus) => {
          const beforeTests = [testResult('T1', priorStatus)];
          const afterTests = [testResult('T1', 'passed')];

          const before = report('RUN-20261201-000000-aaaa', beforeTests);
          const after = report('RUN-20261201-000100-bbbb', afterTests);

          const comparison = compareRuns(before, after);

          if (priorStatus === 'failed' || priorStatus === 'error') {
            expect(comparison.newlyPassing.map((t) => t.testId)).toContain('T1');
          }
        },
      ),
    );
  });
});
