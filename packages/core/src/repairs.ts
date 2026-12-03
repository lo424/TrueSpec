import crypto from 'node:crypto';
import path from 'node:path';
import { KiroProofError } from './errors.js';
import { readJsonSafe, writeJsonAtomic } from './fsutil.js';
import { DATA_DIR } from './project.js';
import { listRunIds, readReport } from './runs.js';

/**
 * A repair attempt is *reported by the agent* (e.g. Kiro via MCP). KiroProof never edits code;
 * the outcome is computed only from later runs that actually executed the test.
 */
export interface RepairAttempt {
  id: string;
  testId: string;
  requirementId?: string;
  failedRunId: string;
  summary: string;
  files: string[];
  reportedBy: string;
  recordedAt: string;
}

export type RepairOutcome = 'pending' | 'verified-passing' | 'still-failing';

export interface RepairWithOutcome extends RepairAttempt {
  outcome: RepairOutcome;
  verifiedByRunId?: string;
}

function file(projectDir: string) {
  return path.join(path.resolve(projectDir), DATA_DIR, 'repairs.json');
}

export function readRepairs(projectDir: string): RepairAttempt[] {
  const r = readJsonSafe<RepairAttempt[]>(file(projectDir));
  return r.ok && Array.isArray(r.value) ? r.value : [];
}

export function recordRepair(projectDir: string, input: Omit<RepairAttempt, 'id' | 'recordedAt'>): RepairAttempt {
  const report = readReport(projectDir, input.failedRunId);
  const test = report.tests.find((t) => t.id === input.testId);
  if (!test) throw new KiroProofError('TEST_NOT_FOUND', `Test ${input.testId} is not in run ${input.failedRunId}`);
  if (test.status !== 'failed' && test.status !== 'error') {
    throw new KiroProofError('INVALID_INPUT', `Test ${input.testId} did not fail in ${input.failedRunId} (status: ${test.status})`, 'Repairs can only be recorded against a failing test.');
  }
  const entry: RepairAttempt = {
    ...input,
    requirementId: input.requirementId ?? test.requirementId,
    summary: input.summary.slice(0, 2000),
    files: input.files.slice(0, 50).map((f) => f.slice(0, 300)),
    id: `REPAIR-${crypto.randomBytes(4).toString('hex')}`,
    recordedAt: new Date().toISOString(),
  };
  const list = readRepairs(projectDir);
  list.unshift(entry);
  writeJsonAtomic(file(projectDir), list.slice(0, 500));
  return entry;
}

/** Outcome = status of the test in the first run started after the repair was recorded that executed it. */
export function repairsWithOutcome(projectDir: string): RepairWithOutcome[] {
  const ids = [...listRunIds(projectDir)].reverse(); // oldest first
  const reports = new Map<string, ReturnType<typeof readReport>>();
  const get = (id: string) => {
    if (!reports.has(id)) {
      try {
        reports.set(id, readReport(projectDir, id));
      } catch {
        return null;
      }
    }
    return reports.get(id) ?? null;
  };
  return readRepairs(projectDir).map((r) => {
    for (const id of ids) {
      const rep = get(id);
      if (!rep || rep.startedAt <= r.recordedAt) continue;
      const t = rep.tests.find((x) => x.id === r.testId);
      if (!t || t.status === 'not-run' || t.status === 'skipped') continue;
      return { ...r, outcome: t.status === 'passed' ? 'verified-passing' : 'still-failing', verifiedByRunId: id };
    }
    return { ...r, outcome: 'pending' as const };
  });
}
