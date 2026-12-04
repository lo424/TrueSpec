import fs from 'node:fs';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  KIROPROOF_VERSION,
  KiroProofError,
  assertRunId,
  compareRuns,
  evidencePath,
  findTest,
  idSchema,
  isApprovedPath,
  latestReport,
  listRunIds,
  listRuns,
  loadProject,
  criteriaStatus,
  projectIdFor,
  readReport,
  readState,
  recordMcpActivity,
  recordAudit,
  redact,
  recordRepair,
  repairsWithOutcome,
  toKiroProofError,
  type RunReport,
} from '@kiroproof/core';
import { runVerification } from '@kiroproof/verification-engine';

export interface McpOptions {
  /** Directories explicitly approved on the command line (in addition to the dashboard registry). */
  projects: string[];
  /** Include projects approved in the dashboard registry (~/.kiroproof/state.json). Default true. */
  includeRegistry?: boolean;
}

type ToolResult = { content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[]; isError?: boolean };

const projectArg = z
  .string()
  .min(1)
  .max(1000)
  .optional()
  .describe('Approved project path, project ID, or project name. Optional when exactly one project is approved.');

function approvedList(opts: McpOptions): string[] {
  const list = opts.projects.map((p) => path.resolve(p));
  const env = process.env.KIROPROOF_PROJECTS;
  if (env) list.push(...env.split(path.delimiter).filter(Boolean).map((p) => path.resolve(p)));
  if (opts.includeRegistry !== false) list.push(...readState().projects.map((p) => p.path));
  return [...new Set(list)];
}

/** Resolves a project argument to an approved directory, or throws PROJECT_NOT_APPROVED. Never reads unapproved paths. */
export function resolveProject(arg: string | undefined, opts: McpOptions): string {
  const approved = approvedList(opts);
  if (!arg) {
    if (approved.length === 1) return approved[0]!;
    throw new KiroProofError(
      'INVALID_INPUT',
      approved.length === 0 ? 'No projects are approved for KiroProof' : `Several projects are approved; pass "project" (one of: ${approved.map((a) => path.basename(a)).join(', ')})`,
      approved.length === 0 ? 'Start the MCP server with "kiroproof mcp --project <dir>".' : undefined,
    );
  }
  for (const a of approved) {
    if (projectIdFor(a) === arg || path.basename(a) === arg) return a;
  }
  const byPath = isApprovedPath(arg, approved);
  if (byPath) return byPath;
  throw new KiroProofError('PROJECT_NOT_APPROVED', `Project "${arg.slice(0, 200)}" is not approved`, 'Only directories passed with --project or added in the KiroProof dashboard can be accessed.');
}

const json = (v: unknown) => JSON.stringify(v, null, 2);

function ok(summary: string, data: unknown, extra: ToolResult['content'] = []): ToolResult {
  return { content: [{ type: 'text', text: `${summary}\n\n${json(data)}` }, ...extra] };
}

function fail(err: unknown): ToolResult {
  const e = toKiroProofError(err);
  return { isError: true, content: [{ type: 'text', text: json({ error: e.toJSON() }) }] };
}

function brief(report: RunReport) {
  return {
    runId: report.runId,
    status: report.status,
    startedAt: report.startedAt,
    durationMs: report.durationMs,
    trigger: report.trigger,
    ...(report.runError ? { runError: report.runError } : {}),
    summary: report.summary,
    coverage: report.coverage,
    failedRequirements: report.requirements.filter((r) => r.status === 'failed').map((r) => ({ id: r.id, title: r.title })),
    failures: report.tests
      .filter((t) => t.status === 'failed' || t.status === 'error')
      .map((t) => ({ testId: t.id, name: t.name, requirementId: t.requirementId, failedStep: t.failure?.stepSummary, message: t.failure?.message, expected: t.failure?.expected, actual: t.failure?.actual })),
  };
}

function reportOrThrow(dir: string, runId?: string): RunReport {
  if (runId) return readReport(dir, assertRunId(runId));
  const r = latestReport(dir);
  if (!r) throw new KiroProofError('RUN_NOT_FOUND', 'This project has no completed runs yet', 'Call run_verification first.');
  return r;
}

/** Builds the KiroProof MCP server. It exposes read tools plus `run_verification`; it never runs shell commands. */
export function createMcpServer(opts: McpOptions): McpServer {
  const server = new McpServer(
    { name: 'kiroproof', version: KIROPROOF_VERSION },
    {
      instructions:
        'KiroProof verifies web apps against their requirements with real browser tests. Typical loop: run_verification → get_failure_evidence for each failing test → fix the code → record_repair_attempt → run_verification again. Never claim a fix works until a later run shows the test passing.',
    },
  );
  let running = false;

  const tool = <S extends z.ZodRawShape>(
    name: string,
    title: string,
    description: string,
    shape: S,
    handler: (args: z.infer<z.ZodObject<S>>) => Promise<ToolResult>,
    readOnly = true,
  ) => {
    server.registerTool(
      name,
      { title, description, inputSchema: shape, annotations: { readOnlyHint: readOnly, openWorldHint: false } },
      (async (args: z.infer<z.ZodObject<S>>) => {
        const info = server.server.getClientVersion();
        const client = info ? `${info.name}${info.version ? ` ${info.version}` : ''}`.slice(0, 80) : undefined;
        try {
          const res = await handler(args);
          const first = res.content.find((c) => c.type === 'text');
          const line = first && 'text' in first ? redact(String(first.text).split('\n')[0] ?? '').slice(0, 200) : '';
          const runId = /RUN-\d{8}-\d{6}-[0-9a-f]{4}/.exec(line)?.[0];
          recordMcpActivity({ tool: name, at: new Date().toISOString(), ok: !res.isError, ...(client ? { client } : {}), ...(runId ? { runId } : {}), ...(line && !res.isError ? { result: line } : {}) });
          if (!readOnly) recordAudit({ source: 'mcp', action: `${name}${client ? ` (${client})` : ''}`, result: res.isError ? 'error' : 'ok' });
          return res;
        } catch (e) {
          recordMcpActivity({ tool: name, at: new Date().toISOString(), ok: false, ...(client ? { client } : {}) });
          return fail(e);
        }
      }) as never,
    );
  };

  tool(
    'run_verification',
    'Run KiroProof verification',
    'Runs the project\'s verification suite in a real Chromium browser and records evidence. Returns run ID, counts, overall status and the report location. Takes seconds to minutes.',
    {
      project: projectArg,
      testIds: z.array(idSchema).max(200).optional().describe('Run only these test IDs (e.g. ["TEST-007"]).'),
      label: z.string().max(120).optional().describe('Optional label, e.g. "after fixing persistence".'),
    },
    async ({ project, testIds, label }) => {
      const dir = resolveProject(project, opts);
      if (running) throw new KiroProofError('RUN_IN_PROGRESS', 'A verification run is already in progress in this MCP server', 'Wait for it to finish.');
      running = true;
      try {
        const report = await runVerification({ projectDir: dir, ...(testIds ? { testIds } : {}), ...(label ? { label } : {}), trigger: 'mcp' });
        const s = report.summary;
        return ok(
          `KiroProof run ${report.runId}: ${report.status.toUpperCase()} — ${s.passed} passed, ${s.failed} failed, ${s.error} error, ${s.skipped} skipped, ${s.notRun} not run.`,
          { ...brief(report), reportHtml: path.join(dir, '.kiroproof', 'runs', report.runId, 'report.html'), next: s.failed + s.error > 0 ? 'Call get_failure_evidence for each failing testId.' : undefined },
        );
      } finally {
        running = false;
      }
    },
    false,
  );

  tool('get_latest_report', 'Latest verification report', 'Summary of the most recent completed run: status, coverage, failed requirements and failures.', { project: projectArg }, async ({ project }) => {
    const dir = resolveProject(project, opts);
    const r = reportOrThrow(dir);
    return ok(`Latest run ${r.runId}: ${r.status}`, brief(r));
  });

  tool(
    'get_test_details',
    'Test details',
    'Full detail for one test in a run: requirement, steps with per-step status, expected/actual, failure and evidence references.',
    { project: projectArg, runId: z.string().max(40).optional().describe('Defaults to the latest run.'), testId: idSchema },
    async ({ project, runId, testId }) => {
      const dir = resolveProject(project, opts);
      const r = reportOrThrow(dir, runId);
      const t = findTest(r, testId);
      const req = r.requirements.find((q) => q.id === t.requirementId);
      return ok(`${t.id} in ${r.runId}: ${t.status}`, { runId: r.runId, requirement: req, test: { ...t, evidence: t.evidence.map((e) => ({ ...e, absolutePath: path.join(dir, '.kiroproof', 'runs', r.runId, e.path) })) } });
    },
  );

  tool(
    'get_failure_evidence',
    'Failure evidence',
    'Evidence for a failing test: failed step, expected vs actual, error, page URL, console errors, reproduction steps, trace path and the failure screenshot (as an image).',
    {
      project: projectArg,
      runId: z.string().max(40).optional().describe('Defaults to the latest run.'),
      testId: idSchema,
      includeScreenshot: z.boolean().optional().describe('Attach the failure screenshot as an image (default true).'),
    },
    async ({ project, runId, testId, includeScreenshot }) => {
      const dir = resolveProject(project, opts);
      const r = reportOrThrow(dir, runId);
      const t = findTest(r, testId);
      if (t.status !== 'failed' && t.status !== 'error') {
        return ok(`${t.id} did not fail in ${r.runId} (status: ${t.status}); there is no failure evidence.`, { runId: r.runId, testId: t.id, status: t.status });
      }
      const shot = [...t.evidence].reverse().find((e) => e.type === 'screenshot');
      const trace = t.evidence.find((e) => e.type === 'trace');
      const extra: ToolResult['content'] = [];
      let screenshotNote = 'No screenshot was captured.';
      if (shot) {
        try {
          const file = evidencePath(dir, r.runId, shot.path);
          const buf = fs.readFileSync(file);
          screenshotNote = file;
          if (includeScreenshot !== false && buf.length <= 1_000_000) extra.push({ type: 'image', data: buf.toString('base64'), mimeType: 'image/png' });
        } catch {
          screenshotNote = `Screenshot ${shot.path} is missing (it may have been deleted).`;
        }
      }
      return ok(
        `${t.id} failed at step ${(t.failure?.stepIndex ?? -1) + 1}: ${t.failure?.message ?? t.status}`,
        {
          runId: r.runId,
          requirementId: t.requirementId,
          test: t.name,
          failure: t.failure,
          reproduction: t.reproduction,
          consoleErrors: t.console.filter((c) => c.type !== 'warning'),
          failedRequests: t.network,
          screenshot: screenshotNote,
          trace: trace ? `${path.join(dir, '.kiroproof', 'runs', r.runId, trace.path)} (open with: npx playwright show-trace <file>)` : null,
          scope: t.scope,
        },
        extra,
      );
    },
  );

  tool('list_requirements', 'List requirements', 'All requirements (from the config and imported sources) with their tests, ambiguity warnings and status in the latest run.', { project: projectArg }, async ({ project }) => {
    const dir = resolveProject(project, opts);
    const p = loadProject(dir);
    if (!p.valid) throw new KiroProofError('CONFIG_INVALID', 'kiroproof.config.json is invalid', undefined, p.issues);
    const latest = latestReport(dir);
    const status = new Map(latest?.requirements.map((r) => [r.id, r.status]) ?? []);
    const testStatus = new Map(latest?.tests.map((t) => [t.id, t.status]) ?? []);
    return ok(`${p.requirements.length} requirement(s)`, {
      latestRunId: latest?.runId ?? null,
      requirements: p.requirements.map((r) => ({
        id: r.id,
        title: r.title,
        category: r.category,
        priority: r.priority,
        source: r.source,
        tests: r.tests.map((t) => t.id),
        latestStatus: status.get(r.id) ?? (r.tests.length ? 'not-run' : 'untested'),
        acceptanceCriteria: criteriaStatus(r.acceptanceCriteria, r.tests, (id) => testStatus.get(id)),
        ambiguities: r.ambiguities,
      })),
      importWarnings: p.importWarnings,
    });
  });

  tool('get_project_status', 'Project status', 'Verification state of the project: config validity, latest run, recent history and repair attempts with their verified outcomes.', { project: projectArg }, async ({ project }) => {
    const dir = resolveProject(project, opts);
    const p = loadProject(dir);
    const latest = latestReport(dir);
    return ok(`${p.name}: ${latest ? `latest run ${latest.runId} ${latest.status}` : 'never verified'}`, {
      project: { name: p.name, id: projectIdFor(dir), configValid: p.valid, issues: p.issues, requirements: p.requirements.length, tests: p.requirements.reduce((n, r) => n + r.tests.length, 0) },
      latest: latest ? brief(latest) : null,
      history: listRuns(dir, 10).map((h) => ({ runId: h.runId, status: h.status, startedAt: h.startedAt, passed: h.summary.passed, failed: h.summary.failed })),
      repairs: repairsWithOutcome(dir).slice(0, 10),
    });
  });

  tool(
    'compare_runs',
    'Compare runs',
    'Compares two runs (default: the latest against the one before it): newly passing, newly failing, unchanged, added and removed tests, and requirement status changes.',
    { project: projectArg, baseRunId: z.string().max(40).optional(), headRunId: z.string().max(40).optional() },
    async ({ project, baseRunId, headRunId }) => {
      const dir = resolveProject(project, opts);
      const ids = listRunIds(dir);
      const head = headRunId ?? ids[0];
      const base = baseRunId ?? ids[ids.indexOf(head ?? '') + 1];
      if (!head || !base) throw new KiroProofError('RUN_NOT_FOUND', 'Need at least two runs to compare');
      const c = compareRuns(readReport(dir, assertRunId(base)), readReport(dir, assertRunId(head)));
      return ok(`${base} → ${head}: ${c.newlyPassing.length} newly passing, ${c.newlyFailing.length} newly failing`, c);
    },
  );

  tool(
    'record_repair_attempt',
    'Record a repair attempt',
    'Records that you changed code to fix a failing test (what you changed and which files). KiroProof does not mark it successful; its outcome is computed from the next run that executes the test.',
    {
      project: projectArg,
      runId: z.string().max(40).describe('The run in which the test failed.'),
      testId: idSchema,
      summary: z.string().min(5).max(2000).describe('What was wrong and what you changed.'),
      files: z.array(z.string().max(300)).max(50).optional().describe('Files you modified, relative to the project.'),
    },
    async ({ project, runId, testId, summary, files }) => {
      const dir = resolveProject(project, opts);
      const entry = recordRepair(dir, { failedRunId: assertRunId(runId), testId, summary, files: files ?? [], reportedBy: 'mcp-agent' });
      return ok(`Recorded ${entry.id}. Outcome is pending until run_verification executes ${testId} again.`, entry);
    },
    false,
  );

  for (const dir of approvedList(opts)) {
    const id = projectIdFor(dir);
    server.registerResource(
      `latest-report-${id}`,
      `kiroproof://projects/${id}/latest-report`,
      { title: `Latest KiroProof report — ${path.basename(dir)}`, description: 'Most recent completed run summary (JSON).', mimeType: 'application/json' },
      async (uri) => {
        const r = latestReport(dir);
        return { contents: [{ uri: uri.href, mimeType: 'application/json', text: json(r ? brief(r) : { message: 'No runs yet' }) }] };
      },
    );
  }

  return server;
}

/** Starts the MCP server on stdio. Logs go to stderr only (stdout is the protocol channel). */
export async function startStdioServer(opts: McpOptions): Promise<void> {
  const server = createMcpServer(opts);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write(`KiroProof MCP server ${KIROPROOF_VERSION} ready on stdio (${approvedList(opts).length} approved project(s))\n`);
  const shutdown = () => {
    void server.close().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
