import type { RequirementRunStatus, RunReport, TestStatus } from './report.js';

export interface TestChange {
  testId: string;
  name: string;
  requirementId: string;
  before: TestStatus | null;
  after: TestStatus | null;
}

export interface RunComparison {
  base: { runId: string; startedAt: string; status: string; configHash: string };
  head: { runId: string; startedAt: string; status: string; configHash: string };
  sameConfig: boolean;
  warnings: string[];
  newlyPassing: TestChange[];
  newlyFailing: TestChange[];
  unchanged: TestChange[];
  otherChanges: TestChange[];
  added: TestChange[];
  removed: TestChange[];
  requirementChanges: { requirementId: string; title: string; before: RequirementRunStatus | null; after: RequirementRunStatus | null }[];
}

const isBad = (s: TestStatus | null) => s === 'failed' || s === 'error';

/** Compares two runs test-by-test. Tests present in only one run are reported separately, never as changes. */
export function compareRuns(base: RunReport, head: RunReport): RunComparison {
  const warnings: string[] = [];
  const sameConfig = base.configHash === head.configHash;
  if (!sameConfig) warnings.push('The configuration changed between these runs; tests with the same ID may define different steps.');
  if (base.project.baseURL !== head.project.baseURL) warnings.push(`Base URL changed (${base.project.baseURL} → ${head.project.baseURL}).`);
  if (base.runError) warnings.push(`${base.runId} ended with a run error: ${base.runError.message}`);
  if (head.runError) warnings.push(`${head.runId} ended with a run error: ${head.runError.message}`);

  const b = new Map(base.tests.map((t) => [t.id, t]));
  const h = new Map(head.tests.map((t) => [t.id, t]));
  const result: RunComparison = {
    base: { runId: base.runId, startedAt: base.startedAt, status: base.status, configHash: base.configHash },
    head: { runId: head.runId, startedAt: head.startedAt, status: head.status, configHash: head.configHash },
    sameConfig,
    warnings,
    newlyPassing: [],
    newlyFailing: [],
    unchanged: [],
    otherChanges: [],
    added: [],
    removed: [],
    requirementChanges: [],
  };
  for (const [id, ht] of h) {
    const bt = b.get(id);
    const change: TestChange = { testId: id, name: ht.name, requirementId: ht.requirementId, before: bt?.status ?? null, after: ht.status };
    if (!bt) result.added.push(change);
    else if (bt.status === ht.status) result.unchanged.push(change);
    else if (ht.status === 'passed' && isBad(bt.status)) result.newlyPassing.push(change);
    else if (isBad(ht.status) && bt.status === 'passed') result.newlyFailing.push(change);
    else if (isBad(ht.status) && !isBad(bt.status)) result.newlyFailing.push(change);
    else if (ht.status === 'passed') result.newlyPassing.push(change);
    else result.otherChanges.push(change);
  }
  for (const [id, bt] of b) {
    if (!h.has(id)) result.removed.push({ testId: id, name: bt.name, requirementId: bt.requirementId, before: bt.status, after: null });
  }
  const br = new Map(base.requirements.map((r) => [r.id, r]));
  const hr = new Map(head.requirements.map((r) => [r.id, r]));
  for (const id of new Set([...br.keys(), ...hr.keys()])) {
    const before = br.get(id)?.status ?? null;
    const after = hr.get(id)?.status ?? null;
    if (before !== after) result.requirementChanges.push({ requirementId: id, title: (hr.get(id) ?? br.get(id))!.title, before, after });
  }
  return result;
}
