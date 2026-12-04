import { reportIntegrity } from './provenance.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { KiroProofError } from './errors.js';
import { readJsonSafe } from './fsutil.js';
import { assertRunId, resolveInside, RUN_ID_PATTERN } from './paths.js';
import { DATA_DIR } from './project.js';
import { toSummaryRecord, type RunReport, type RunSummaryRecord, type TestResult } from './report.js';

export function runsDir(projectDir: string): string {
  return path.join(path.resolve(projectDir), DATA_DIR, 'runs');
}

export function runDir(projectDir: string, runId: string): string {
  return path.join(runsDir(projectDir), assertRunId(runId));
}

/** RUN-YYYYMMDD-HHMMSS-xxxx (UTC) — sortable and unique enough for local use. */
export function newRunId(now = new Date()): string {
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  const d = `${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}`;
  const t = `${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}`;
  const rand = crypto.randomBytes(3).toString('hex').slice(0, 4);
  return `RUN-${d}-${t}-${rand}`;
}

/** Lists run IDs newest first. Unknown directory names are ignored. */
export function listRunIds(projectDir: string): string[] {
  const dir = runsDir(projectDir);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && RUN_ID_PATTERN.test(d.name))
    .map((d) => d.name)
    .sort()
    .reverse();
}

/** History summaries; corrupted runs are listed with `corrupted: true` instead of crashing the listing. */
export function listRuns(projectDir: string, limit = 200): RunSummaryRecord[] {
  const out: RunSummaryRecord[] = [];
  for (const id of listRunIds(projectDir).slice(0, limit)) {
    const dir = runDir(projectDir, id);
    const s = readJsonSafe<RunSummaryRecord>(path.join(dir, 'summary.json'));
    if (s.ok && s.value && s.value.runId === id) {
      out.push({ ...s.value, integrity: reportIntegrity(dir, s.value.reportSha256) });
      continue;
    }
    const r = readJsonSafe<RunReport>(path.join(dir, 'report.json'));
    if (r.ok && r.value?.runId === id) {
      out.push(toSummaryRecord(r.value));
      continue;
    }
    out.push({
      runId: id,
      trigger: 'cli',
      status: 'error',
      startedAt: '',
      durationMs: 0,
      configHash: '',
      summary: { total: 0, passed: 0, failed: 0, skipped: 0, error: 0, notRun: 0, flaky: 0 },
      coverage: { requirementsTotal: 0, withTests: 0, executed: 0, verified: 0, failed: 0, untested: 0 },
      failedRequirements: [],
      failedTests: [],
      corrupted: true,
      runError: { code: 'REPORT_CORRUPTED', message: r.ok ? 'Report does not match its directory' : r.message },
    });
  }
  return out;
}

export function readReport(projectDir: string, runId: string): RunReport {
  const file = path.join(runDir(projectDir, runId), 'report.json');
  const r = readJsonSafe<RunReport>(file);
  if (!r.ok) {
    if (r.reason === 'missing') throw new KiroProofError('RUN_NOT_FOUND', `Run ${runId} was not found`, 'List runs with "kiroproof history".');
    throw new KiroProofError('REPORT_CORRUPTED', `Report for ${runId} is corrupted`, 'Delete the run or re-run verification.', r.message);
  }
  if (!r.value || r.value.runId !== runId || !Array.isArray(r.value.tests)) {
    throw new KiroProofError('REPORT_CORRUPTED', `Report for ${runId} has an unexpected shape`);
  }
  return r.value;
}

/** Latest *completed* run (skips corrupted and still-running reports). */
export function latestReport(projectDir: string): RunReport | null {
  for (const id of listRunIds(projectDir)) {
    try {
      const r = readReport(projectDir, id);
      if (r.status !== 'running') return r;
    } catch {
      /* skip corrupted */
    }
  }
  return null;
}

export function findTest(report: RunReport, testId: string): TestResult {
  const t = report.tests.find((x) => x.id === testId);
  if (!t) throw new KiroProofError('TEST_NOT_FOUND', `Test ${testId} is not part of run ${report.runId}`, `Tests in this run: ${report.tests.map((x) => x.id).join(', ')}`);
  return t;
}

/** Resolves an evidence file inside a run directory (no traversal, no symlink escape). */
export function evidencePath(projectDir: string, runId: string, relative: string): string {
  const dir = runDir(projectDir, runId);
  const file = resolveInside(dir, relative);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    throw new KiroProofError('RUN_NOT_FOUND', `Evidence file not found: ${relative}`, 'It may have been removed by retention cleanup.');
  }
  return file;
}

export function deleteRun(projectDir: string, runId: string): void {
  const dir = runDir(projectDir, runId);
  if (!fs.existsSync(dir)) throw new KiroProofError('RUN_NOT_FOUND', `Run ${runId} was not found`);
  fs.rmSync(dir, { recursive: true, force: true });
}

/** Keeps the newest `keep` runs and deletes the rest. Returns deleted run IDs. */
export function applyRetention(projectDir: string, keep: number): string[] {
  if (!Number.isInteger(keep) || keep < 1) throw new KiroProofError('INVALID_INPUT', 'keep must be a positive integer');
  const ids = listRunIds(projectDir);
  const remove = ids.slice(keep);
  for (const id of remove) fs.rmSync(runDir(projectDir, id), { recursive: true, force: true });
  return remove;
}

export function evidenceContentType(file: string): string {
  const ext = path.extname(file).toLowerCase();
  return (
    {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.json': 'application/json',
      '.zip': 'application/zip',
      '.log': 'text/plain; charset=utf-8',
      '.txt': 'text/plain; charset=utf-8',
      '.html': 'text/html; charset=utf-8',
    }[ext] ?? 'application/octet-stream'
  );
}
