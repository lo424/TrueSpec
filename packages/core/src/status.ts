import type {
  CoverageSummary,
  CriterionResult,
  RequirementResult,
  RequirementRunStatus,
  RunError,
  RunStatus,
  RunSummary,
  TestResult,
  TestStatus,
} from './report.js';

/** Counts each status separately; skipped and not-run are never folded into passed. */
export function summarizeTests(tests: Pick<TestResult, 'status' | 'flaky'>[]): RunSummary {
  const s: RunSummary = { total: tests.length, passed: 0, failed: 0, skipped: 0, error: 0, notRun: 0, flaky: 0 };
  for (const t of tests) {
    if (t.status === 'passed') s.passed++;
    else if (t.status === 'failed') s.failed++;
    else if (t.status === 'skipped') s.skipped++;
    else if (t.status === 'error') s.error++;
    else s.notRun++;
    if (t.flaky) s.flaky++;
  }
  return s;
}

/**
 * Overall run status:
 * run error → error; cancelled → cancelled; any failed/error test → failed;
 * at least one passed → passed; nothing executed → error.
 */
export function overallStatus(summary: RunSummary, opts: { runError?: RunError; cancelled?: boolean }): Exclude<RunStatus, 'running'> {
  if (opts.runError) return 'error';
  if (opts.cancelled) return 'cancelled';
  if (summary.failed > 0 || summary.error > 0) return 'failed';
  if (summary.passed > 0) return 'passed';
  return 'error';
}

/** A requirement is verified only if every one of its tests executed and passed. */
export function requirementStatus(testStatuses: TestStatus[]): RequirementRunStatus {
  if (testStatuses.length === 0) return 'untested';
  if (testStatuses.some((s) => s === 'failed' || s === 'error')) return 'failed';
  const executed = testStatuses.filter((s) => s === 'passed');
  if (executed.length === 0) return 'not-run';
  if (executed.length === testStatuses.length) return 'verified';
  // Some passed, others skipped / not-run: not fully verified.
  return 'not-run';
}

/**
 * Status of each acceptance criterion, from the tests that declare `criteria: [n]`.
 * A criterion no test claims is "untested" — it is never inferred from the requirement's status.
 */
export function criteriaStatus(
  criteria: string[],
  tests: { id: string; criteria?: number[] }[],
  statusOf: (testId: string) => TestStatus | undefined,
): CriterionResult[] {
  return criteria.map((text, i) => {
    const n = i + 1;
    const testIds = tests.filter((t) => t.criteria?.includes(n)).map((t) => t.id);
    const statuses = testIds.map((id) => statusOf(id));
    const status: RequirementRunStatus = testIds.length === 0 ? 'untested' : statuses.every((s) => s === undefined) ? 'not-run' : requirementStatus(statuses.map((s) => s ?? 'not-run'));
    return { number: n, text, status, testIds };
  });
}

export function coverageOf(reqs: Pick<RequirementResult, 'status' | 'testIds'>[], tests: Pick<TestResult, 'id' | 'status'>[]): CoverageSummary {
  const statusById = new Map(tests.map((t) => [t.id, t.status]));
  let withTests = 0;
  let executed = 0;
  let verified = 0;
  let failed = 0;
  for (const r of reqs) {
    if (r.testIds.length > 0) withTests++;
    if (r.testIds.some((id) => {
      const s = statusById.get(id);
      return s === 'passed' || s === 'failed' || s === 'error';
    })) executed++;
    if (r.status === 'verified') verified++;
    if (r.status === 'failed') failed++;
  }
  return { requirementsTotal: reqs.length, withTests, executed, verified, failed, untested: reqs.length - withTests };
}
