import type { Locator, Priority, RequirementCategory, StepAction } from './schema.js';

export type TestStatus = 'passed' | 'failed' | 'skipped' | 'error' | 'not-run';
export type StepStatus = 'passed' | 'failed' | 'error' | 'not-run';
export type RunStatus = 'running' | 'passed' | 'failed' | 'error' | 'cancelled';
export type RequirementRunStatus = 'verified' | 'failed' | 'not-run' | 'untested';
export type EvidenceType = 'screenshot' | 'trace' | 'log' | 'console' | 'network' | 'accessibility';

export interface Evidence {
  id: string;
  type: EvidenceType;
  runId: string;
  testId: string;
  /** Path relative to the run directory, always forward slashes. */
  path: string;
  contentType: string;
  createdAt: string;
  description: string;
  stepIndex?: number;
  bytes?: number;
}

export interface StepResult {
  index: number;
  action: StepAction;
  /** Human readable summary, e.g. `fill label "Title" with "Biology"`. Secrets are masked. */
  summary: string;
  status: StepStatus;
  durationMs: number;
  error?: string;
}

export interface FailureInfo {
  stepIndex: number;
  action: StepAction;
  stepSummary: string;
  message: string;
  expected?: string;
  actual?: string;
  url?: string;
  kind: 'assertion' | 'timeout' | 'navigation' | 'browser' | 'internal';
  transient: boolean;
  /**
   * When the step's target matched nothing: similar elements found on the page, as replacement locators to review.
   * Never applied automatically.
   */
  suggestedLocators?: { locator: Locator; found: string; score: number }[];
}

export interface ConsoleEntry {
  type: 'error' | 'warning' | 'pageerror';
  text: string;
  url?: string;
  at: string;
}

export interface NetworkFailure {
  method: string;
  url: string;
  status?: number;
  failure?: string;
  at: string;
}

export interface A11yViolation {
  id: string;
  impact: string | null;
  help: string;
  helpUrl: string;
  nodes: number;
  targets: string[];
}

export interface Attempt {
  attempt: number;
  status: TestStatus;
  durationMs: number;
  failure?: FailureInfo;
}

export interface TestResult {
  id: string;
  name: string;
  requirementId: string;
  description?: string;
  expected?: string;
  status: TestStatus;
  skipReason?: string;
  flaky: boolean;
  startedAt?: string;
  durationMs: number;
  steps: StepResult[];
  attempts: Attempt[];
  failure?: FailureInfo;
  evidence: Evidence[];
  console: ConsoleEntry[];
  network: NetworkFailure[];
  accessibility?: { violations: A11yViolation[]; failOn: string[] };
  /** Browser Performance API readings for the last page the test was on (absent if no http page was loaded). */
  performance?: PerformanceMetrics;
  /** Visual comparisons made by expectScreenshot steps in this test. */
  visual?: VisualResult[];
  reproduction: string[];
  /** Plain-language statement of what this test does and does not prove. */
  scope: string;
}

export interface RequirementResult {
  id: string;
  title: string;
  category: RequirementCategory;
  priority: Priority;
  source?: string;
  status: RequirementRunStatus;
  testIds: string[];
  /** Per acceptance criterion: which tests cover it and what they proved in this run. */
  criteria?: CriterionResult[];
}

export interface CriterionResult {
  /** 1-based, matching the numbering in the requirements file. */
  number: number;
  text: string;
  status: RequirementRunStatus;
  testIds: string[];
}

export interface RunSummary {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  error: number;
  notRun: number;
  flaky: number;
}

export interface CoverageSummary {
  requirementsTotal: number;
  withTests: number;
  executed: number;
  verified: number;
  failed: number;
  untested: number;
}

export interface RunError {
  code: string;
  message: string;
  hint?: string;
}

export interface RunReport {
  schemaVersion: 1;
  runId: string;
  label?: string;
  trigger: 'cli' | 'dashboard' | 'mcp' | 'api' | 'test';
  project: { name: string; baseURL: string };
  configHash: string;
  selection: { testIds: string[] | null };
  startedAt: string;
  finishedAt?: string;
  durationMs: number;
  status: RunStatus;
  runError?: RunError;
  environment: {
    kiroproofVersion: string;
    node: string;
    platform: string;
    browser: string;
    browserVersion?: string;
    headless: boolean;
  };
  summary: RunSummary;
  coverage: CoverageSummary;
  requirements: RequirementResult[];
  tests: TestResult[];
  previousRunId?: string;
  /** Git commit/branch of the project when the run started (absent outside a git repository). */
  source?: { commit: string; branch: string; dirty: boolean };
}

/** Compact form stored in summary.json and returned by history listings. */
export interface RunSummaryRecord {
  runId: string;
  label?: string;
  trigger: RunReport['trigger'];
  status: RunStatus;
  startedAt: string;
  finishedAt?: string;
  durationMs: number;
  configHash: string;
  summary: RunSummary;
  coverage: CoverageSummary;
  failedRequirements: string[];
  failedTests: string[];
  runError?: RunError;
  corrupted?: boolean;
  /** SHA-256 of report.json at the moment the run finished. */
  reportSha256?: string;
  /** Computed when listing: whether report.json still matches reportSha256. */
  integrity?: 'intact' | 'modified' | 'unrecorded';
  source?: RunReport['source'];
}

export function toSummaryRecord(r: RunReport): RunSummaryRecord {
  return {
    runId: r.runId,
    ...(r.label ? { label: r.label } : {}),
    trigger: r.trigger,
    status: r.status,
    startedAt: r.startedAt,
    ...(r.finishedAt ? { finishedAt: r.finishedAt } : {}),
    durationMs: r.durationMs,
    configHash: r.configHash,
    summary: r.summary,
    coverage: r.coverage,
    failedRequirements: r.requirements.filter((q) => q.status === 'failed').map((q) => q.id),
    failedTests: r.tests.filter((t) => t.status === 'failed' || t.status === 'error').map((t) => t.id),
    ...(r.runError ? { runError: r.runError } : {}),
    ...(r.source ? { source: r.source } : {}),
  };
}

/** Measured by the browser (Navigation Timing, largest-contentful-paint and layout-shift entries). */
export interface PerformanceMetrics {
  url: string;
  /** navigation start → load event end */
  loadMs?: number;
  /** navigation start → DOMContentLoaded event end */
  domContentLoadedMs?: number;
  /** Largest Contentful Paint, if the browser reported one */
  lcpMs?: number;
  /** Cumulative Layout Shift (sum of shifts without recent input) */
  cls?: number;
  /** Total transferred bytes of the navigation document plus resources the page reported */
  transferBytes?: number;
  /** Number of resource requests the page reported */
  resources?: number;
}

export interface VisualResult {
  name: string;
  /** created: no baseline existed, so the current image became it (nothing was compared). */
  status: 'matched' | 'changed' | 'created' | 'updated' | 'size-changed';
  diffRatio?: number;
  maxDiffRatio: number;
  /** Project-relative path of the baseline image. */
  baseline: string;
  /** Run-relative evidence paths. */
  actual?: string;
  diff?: string;
}
