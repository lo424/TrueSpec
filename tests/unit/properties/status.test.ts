import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { criteriaStatus } from '@kiroproof/core';
import type { TestStatus } from '@kiroproof/core';

describe('criteriaStatus() properties', () => {
  /**
   * Property: Validates KP-11 — follows documented rules:
   * - untested if no test claims it
   * - failed if any test status is 'failed' or 'error'
   * - verified if all tests are 'passed'
   * - not-run if tests exist but none are executed or all are not-run/skipped
   */
  it('follows documented rules for all criterion statuses', () => {
    const criteriaArb = fc.array(fc.string().filter((s) => s.length > 0 && s.length < 50), {
      minLength: 1,
      maxLength: 10,
    });

    fc.assert(
      fc.property(criteriaArb, (criteria) => {
        // Generate tests with various coverage patterns
        const testsArb = fc.array(
          fc.record({
            id: fc.string().filter((s) => s.length > 0),
            criteria: fc.option(
              fc.array(
                fc.integer({ min: 1, max: criteria.length }),
                { maxLength: criteria.length },
              ),
              { freq: 2 },
            ),
          }),
          { maxLength: 15 },
        );

        return fc.sample(testsArb, 1).every((tests) => {
          // Generate test statuses (using oneof to control distribution)
          const testStatuses: Record<string, TestStatus> = {};
          tests.forEach((t, idx) => {
            const statuses: TestStatus[] = ['passed', 'failed', 'error', 'skipped', 'not-run'];
            testStatuses[t.id] = statuses[idx % 5]!;
          });

          const result = criteriaStatus(criteria, tests, (id) => testStatuses[id]);

          // Check each criterion follows the rules
          for (const criterion of result) {
            const n = criterion.number;
            const testIds = tests.filter((t) => t.criteria?.includes(n)).map((t) => t.id);
            const statuses = testIds.map((id) => testStatuses[id]);

            // Rule 1: If no test claims it, status is 'untested'
            if (testIds.length === 0) {
              expect(criterion.status).toBe('untested');
            }
            // Rule 2: If any test status is 'failed' or 'error', result is 'failed'
            else if (statuses.some((s) => s === 'failed' || s === 'error')) {
              expect(criterion.status).toBe('failed');
            }
            // Rule 3: If all tests are 'passed', result is 'verified'
            else if (statuses.every((s) => s === 'passed')) {
              expect(criterion.status).toBe('verified');
            }
            // Rule 4: Otherwise (some are skipped/not-run), result is 'not-run'
            else {
              expect(criterion.status).toBe('not-run');
            }
          }

          return true;
        });
      }),
    );
  });

  /**
   * Property: Empty testIds list always produces 'untested' status.
   */
  it('marks criteria untested when no tests cover them', () => {
    fc.assert(
      fc.property(
        fc.array(fc.string().filter((s) => s.length > 0), {
          minLength: 1,
          maxLength: 5,
        }),
        (criteria) => {
          // Tests that don't declare criteria for the generated ones
          const tests = [
            { id: 'T1', criteria: undefined },
            { id: 'T2', criteria: undefined },
          ];

          const result = criteriaStatus(criteria, tests, () => 'passed');

          result.forEach((c) => {
            expect(c.status).toBe('untested');
          });
        },
      ),
    );
  });

  /**
   * Property: Any failed or error test status makes the criterion 'failed'.
   */
  it('fails a criterion when any covering test fails or errors', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.oneof(
            fc.constant('passed' as const),
            fc.constant('failed' as const),
            fc.constant('error' as const),
          ),
          { minLength: 1, maxLength: 10 },
        ),
        (statuses) => {
          const criteria = ['Test me'];
          const tests = statuses.map((_, idx) => ({
            id: `T${idx}`,
            criteria: [1], // All cover criterion 1
          }));

          const statusMap: Record<string, TestStatus> = {};
          tests.forEach((t, idx) => {
            statusMap[t.id] = statuses[idx];
          });

          const result = criteriaStatus(criteria, tests, (id) => statusMap[id]);

          if (statuses.some((s) => s === 'failed' || s === 'error')) {
            expect(result[0]!.status).toBe('failed');
          } else {
            expect(result[0]!.status).toBe('verified');
          }
        },
      ),
    );
  });

  /**
   * Property: All covered tests must pass for criterion to be 'verified'.
   */
  it('verifies a criterion only when all covering tests passed', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constant('passed' as const), {
          minLength: 1,
          maxLength: 5,
        }),
        (passedStatuses) => {
          const criteria = ['All pass'];
          const tests = passedStatuses.map((_, idx) => ({
            id: `T${idx}`,
            criteria: [1],
          }));

          const result = criteriaStatus(criteria, tests, () => 'passed');

          expect(result[0]!.status).toBe('verified');
        },
      ),
    );
  });

  /**
   * Property: Criterion numbers are 1-based, matching array indices + 1.
   */
  it('uses 1-based criterion numbers', () => {
    fc.assert(
      fc.property(
        fc.array(fc.string().filter((s) => s.length > 0), {
          minLength: 1,
          maxLength: 10,
        }),
        (criteria) => {
          const tests = [{ id: 'T1', criteria: undefined }];

          const result = criteriaStatus(criteria, tests, () => undefined);

          result.forEach((c, idx) => {
            expect(c.number).toBe(idx + 1);
          });
        },
      ),
    );
  });

  /**
   * Property: Criterion result includes all test IDs that cover it.
   */
  it('records all test IDs that cover each criterion', () => {
    fc.assert(
      fc.property(
        fc.tuple(
          fc.array(fc.string().filter((s) => s.length > 0), {
            minLength: 1,
            maxLength: 5,
          }),
          fc.array(
            fc.record({
              id: fc.string().filter((s) => s.length > 0),
              criteria: fc.array(fc.integer({ min: 1, max: 3 }), {
                maxLength: 3,
              }),
            }),
            { maxLength: 10 },
          ),
        ),
        ([criteria, tests]) => {
          const result = criteriaStatus(criteria, tests, () => 'passed');

          result.forEach((c) => {
            const expectedTestIds = tests
              .filter((t) => t.criteria.includes(c.number))
              .map((t) => t.id);
            expect(c.testIds).toEqual(expectedTestIds);
          });
        },
      ),
    );
  });
});
