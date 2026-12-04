import type {
  Ambiguity,
  ConfigIssue,
  ImportResult,
  InitPlan,
  McpActivity,
  Preferences,
  ProjectEntry,
  RepairWithOutcome,
  RequirementCategory,
  RequirementRunStatus,
  Priority,
  RunComparison,
  RunReport,
  RunSummaryRecord,
  SuggestedTest,
  TestDefinition,
  TestStatus,
} from '@kiroproof/core';

export type {
  Ambiguity, ConfigIssue, ImportResult, InitPlan, McpActivity, Preferences, ProjectEntry, RepairWithOutcome, RequirementCategory,
  RequirementRunStatus, Priority, RunComparison, RunReport, RunSummaryRecord, SuggestedTest, TestDefinition, TestStatus,
};
import type { RunEvent } from '@kiroproof/verification-engine';
export type { RunEvent };
export type { TestResult, Evidence, StepResult } from '@kiroproof/core';

export interface ProjectSummary extends ProjectEntry {
  exists: boolean;
  hasConfig: boolean;
}

export interface AppStateDTO {
  version: string;
  home: string;
  projects: ProjectSummary[];
  activeProjectId: string | null;
  preferences: Preferences;
  exampleProjectPath: string | null;
}

export interface CriterionDTO {
  number: number;
  text: string;
  status: RequirementRunStatus;
  testIds: string[];
}

export interface RequirementDTO {
  id: string;
  title: string;
  description: string;
  category: RequirementCategory;
  priority: Priority;
  acceptanceCriteria: string[];
  source: string;
  origin: 'config' | 'imported' | 'config+imported';
  ambiguities: Ambiguity[];
  latestStatus: RequirementRunStatus;
  criteria: CriterionDTO[];
  tests: (TestDefinition & { latestStatus: TestStatus })[];
  history: { runId: string; startedAt: string; status: RequirementRunStatus | null }[];
}

export interface ProjectConfigDTO {
  name: string;
  baseURL: string;
  allowedOrigins: string[];
  requirementSources: string[];
  browser: { name: string; headless: boolean; viewport: { width: number; height: number } };
  timeouts: { step: number; test: number; navigation: number };
  evidence: { screenshots: 'on-failure' | 'always' | 'off'; trace: 'on-failure' | 'always' | 'off'; retainRuns: number };
  retries: number;
  allowDestructive: boolean;
}

export type ProjectDetail =
  | { project: ProjectSummary; hasConfig: false; initPlan: InitPlan }
  | {
      project: ProjectSummary;
      hasConfig: true;
      valid: boolean;
      issues: ConfigIssue[];
      importWarnings: string[];
      configHash: string;
      config: ProjectConfigDTO | null;
      requirements: RequirementDTO[];
      latestRunId: string | null;
      activeRun: { runId: string; startedAt: string } | null;
      repairs: RepairWithOutcome[];
    };

export interface IntegrationsDTO {
  cliEntry: string | null;
  cliBuilt: boolean;
  node: string;
  launchCommand: string;
  snippet: unknown;
  kiro: { file: string; configured: boolean; disabled?: boolean; scope?: 'project' | 'parent workspace' | 'user' } | null;
  activity: McpActivity[];
  tools: { name: string; description: string }[];
}

export class ApiError extends Error {
  constructor(message: string, readonly code: string, readonly hint?: string, readonly status?: number) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: method === 'GET' ? {} : { 'content-type': 'application/json' },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
    });
  } catch {
    throw new ApiError('Cannot reach the KiroProof server', 'NETWORK', 'Is "kiroproof serve" still running?');
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON */
  }
  if (!res.ok) {
    const e = (data as { error?: { message?: string; code?: string; hint?: string } } | null)?.error;
    throw new ApiError(e?.message ?? `Request failed (${res.status})`, e?.code ?? 'HTTP', e?.hint, res.status);
  }
  return data as T;
}

const enc = encodeURIComponent;

export const api = {
  state: () => request<AppStateDTO>('GET', '/api/state'),
  setPreferences: (p: Partial<Preferences>) => request<Preferences>('PUT', '/api/preferences', p),
  addProject: (path: string) => request<ProjectSummary>('POST', '/api/projects', { path }),
  activate: (id: string) => request<ProjectSummary>('POST', `/api/projects/${enc(id)}/activate`),
  removeProject: (id: string) => request<{ removed: string }>('DELETE', `/api/projects/${enc(id)}`),
  project: (id: string) => request<ProjectDetail>('GET', `/api/projects/${enc(id)}`),
  init: (id: string, body: { name?: string; baseURL?: string }) => request<InitPlan>('POST', `/api/projects/${enc(id)}/init`, { ...body, confirm: true }),
  saveSettings: (id: string, body: Record<string, unknown>) => request<{ ok: true }>('PUT', `/api/projects/${enc(id)}/settings`, body),
  upsertRequirement: (id: string, body: Omit<RequirementDTO, 'tests' | 'history' | 'latestStatus' | 'ambiguities' | 'origin' | 'source' | 'criteria'>) =>
    request<{ ok: true }>('POST', `/api/projects/${enc(id)}/requirements`, body),
  deleteRequirement: (id: string, reqId: string) => request<{ ok: true }>('DELETE', `/api/projects/${enc(id)}/requirements/${enc(reqId)}`),
  suggestions: (id: string, reqId: string) =>
    request<{ requirementId: string; ambiguities: Ambiguity[]; suggestions: SuggestedTest[]; note: string }>('POST', `/api/projects/${enc(id)}/requirements/${enc(reqId)}/suggestions`),
  addTests: (id: string, reqId: string, tests: unknown[]) => request<{ added: string[] }>('POST', `/api/projects/${enc(id)}/requirements/${enc(reqId)}/tests`, { tests, markSkipped: true }),
  audit: () => request<{ readOnly: boolean; entries: { at: string; user: string; source: string; action: string; result: number | string; project?: string }[] }>('GET', '/api/audit'),
  aiStatus: () => request<{ configured: boolean; provider: 'anthropic' | 'gemini' | null; model: string | null; note: string }>('GET', '/api/ai/status'),
  aiTests: (id: string, reqId: string) => request<{ model: string; added: string[]; rejected: { name: string; reason: string }[]; inventorySize: number }>('POST', `/api/projects/${enc(id)}/requirements/${enc(reqId)}/ai-tests`),
  importCandidates: (id: string) => request<{ path: string; kind: 'kiro-spec' | 'markdown'; imported: boolean }[]>('GET', `/api/projects/${enc(id)}/import/candidates`),
  importPreview: (id: string, path: string) => request<ImportResult>('POST', `/api/projects/${enc(id)}/import/preview`, { path }),
  importSource: (id: string, path: string) => request<{ ok: true }>('POST', `/api/projects/${enc(id)}/import`, { path }),
  runs: (id: string) => request<RunSummaryRecord[]>('GET', `/api/projects/${enc(id)}/runs`),
  run: (id: string, runId: string) => request<RunReport>('GET', `/api/projects/${enc(id)}/runs/${enc(runId)}`),
  activeRun: (id: string) => request<{ runId: string; startedAt: string; events: RunEvent[] } | null>('GET', `/api/projects/${enc(id)}/runs/active`),
  startRun: (id: string, body: { testIds?: string[]; label?: string } = {}) => request<{ runId: string }>('POST', `/api/projects/${enc(id)}/runs`, body),
  cancelRun: (id: string, runId: string) => request<{ cancelling: string }>('POST', `/api/projects/${enc(id)}/runs/${enc(runId)}/cancel`),
  deleteRun: (id: string, runId: string) => request<{ deleted: string }>('DELETE', `/api/projects/${enc(id)}/runs/${enc(runId)}`),
  retention: (id: string, keep: number) => request<{ deleted: string[] }>('POST', `/api/projects/${enc(id)}/retention`, { keep }),
  compare: (id: string, base: string, head: string) => request<RunComparison>('GET', `/api/projects/${enc(id)}/compare?base=${enc(base)}&head=${enc(head)}`),
  integrations: (projectId?: string) => request<IntegrationsDTO>('GET', `/api/integrations${projectId ? `?projectId=${enc(projectId)}` : ''}`),
  fileUrl: (id: string, runId: string, rel: string) => `/api/projects/${enc(id)}/runs/${enc(runId)}/files/${rel.split('/').map(enc).join('/')}`,
};
