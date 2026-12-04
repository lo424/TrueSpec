import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collectPageInventory, renderReportPdf } from '@kiroproof/verification-engine';
import { aiConfigured, aiDataNote, aiModel, aiProvider, draftTestsWithAi } from './ai.js';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import { z } from 'zod';
import {
  CONFIG_FILE,
  KIROPROOF_VERSION,
  KiroProofError,
  addRequirementSource,
  addTestsToRequirement,
  applyInit,
  applyRetention,
  assertRunId,
  categorySchema,
  compareRuns,
  criteriaStatus,
  cloneGitHubRepo,
  readAudit,
  recordAudit,
  parseGitHubUrl,
  deleteRequirement,
  deleteRun,
  evidenceContentType,
  evidencePath,
  forgetProject,
  findRequirementSources,
  formatIssues,
  getApprovedProject,
  approveProject,
  hasConfig,
  idSchema,
  kiroproofHome,
  listRunIds,
  listRuns,
  loadProject,
  parseRequirementsSource,
  planInit,
  prioritySchema,
  readMcpActivity,
  readReport,
  readState,
  repairsWithOutcome,
  resolveInside,
  suggestTests,
  testSchema,
  toKiroProofError,
  updateConfig,
  updatePreferences,
  upsertRequirement,
  type ProjectEntry,
  type RunReport,
} from '@kiroproof/core';
import { RunManager } from './runs.js';

export { RunManager } from './runs.js';

export interface ServerOptions {
  /** Directory containing the built dashboard (index.html). Optional. */
  dashboardDir?: string;
  /** Absolute path to the CLI entry, used for MCP configuration snippets. */
  cliEntry?: string;
  /** Path to the bundled example project, offered on the welcome screen. */
  exampleProjectPath?: string;
  logger?: boolean;
  /** Viewer mode: every state-changing request (runs, edits, imports, deletes) is refused. */
  readOnly?: boolean;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function hostnameOf(hostHeader: string | undefined): string {
  if (!hostHeader) return '';
  if (hostHeader.startsWith('[')) return hostHeader.slice(0, hostHeader.indexOf(']') + 1);
  return hostHeader.split(':')[0]!.toLowerCase();
}

function isLoopbackOrigin(origin: string): boolean {
  try {
    const u = new URL(origin);
    return (u.protocol === 'http:' || u.protocol === 'https:') && LOOPBACK_HOSTS.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function sendError(reply: FastifyReply, err: unknown) {
  const e = toKiroProofError(err);
  const status =
    {
      PROJECT_NOT_APPROVED: 404, PROJECT_NOT_FOUND: 404, RUN_NOT_FOUND: 404, TEST_NOT_FOUND: 404, REQUIREMENT_NOT_FOUND: 404, CONFIG_NOT_FOUND: 404,
      INVALID_INPUT: 400, CONFIG_INVALID: 422, IMPORT_UNSUPPORTED: 422, PATH_OUTSIDE_PROJECT: 403, PERMISSION_DENIED: 403,
      RUN_IN_PROGRESS: 409, CONFIG_EXISTS: 409, NO_TESTS: 422, REPORT_CORRUPTED: 500,
    }[e.code as string] ?? 500;
  return reply.code(status).send({ error: e.toJSON() });
}

function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data ?? {});
  if (!r.success) throw new KiroProofError('INVALID_INPUT', 'Invalid request', formatIssues(r.error).map((i) => `${i.path}: ${i.message}`).join('\n'));
  return r.data;
}

function projectSummary(p: ProjectEntry) {
  const exists = fs.existsSync(p.path);
  return { ...p, exists, hasConfig: exists && hasConfig(p.path) };
}

/** The project's display name from its config, if the config exists and has one. */
function configName(dir: string): string | undefined {
  try {
    if (!hasConfig(dir)) return undefined;
    const name = loadProject(dir).name;
    return name || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Looks for a KiroProof entry in Kiro MCP config files: the project, up to three parent folders (Kiro may have the
 * parent workspace open), then the user-level ~/.kiro config. Reads files only; it cannot tell whether Kiro is running.
 */
function kiroMcpConfigured(dir: string): { file: string; configured: boolean; disabled?: boolean; scope?: 'project' | 'parent workspace' | 'user' } {
  const candidates: { file: string; label: string; scope: 'project' | 'parent workspace' | 'user' }[] = [];
  let d = path.resolve(dir);
  for (let i = 0; i < 4; i++) {
    candidates.push({ file: path.join(d, '.kiro', 'settings', 'mcp.json'), label: i === 0 ? '.kiro/settings/mcp.json' : `${'../'.repeat(i)}.kiro/settings/mcp.json`, scope: i === 0 ? 'project' : 'parent workspace' });
    const up = path.dirname(d);
    if (up === d) break;
    d = up;
  }
  candidates.push({ file: path.join(os.homedir(), '.kiro', 'settings', 'mcp.json'), label: '~/.kiro/settings/mcp.json', scope: 'user' });
  for (const c of candidates) {
    try {
      const json = JSON.parse(fs.readFileSync(c.file, 'utf8')) as { mcpServers?: Record<string, { args?: string[]; command?: string; disabled?: boolean }> };
      const entry = Object.entries(json.mcpServers ?? {}).find(([name, s]) => /kiroproof/i.test(name) || (s.args ?? []).some((a) => /kiroproof|packages[\\/]cli/i.test(a)));
      if (entry) return { file: c.label, configured: true, disabled: entry[1].disabled === true, scope: c.scope };
    } catch {
      /* missing or unreadable — try the next location */
    }
  }
  return { file: '.kiro/settings/mcp.json', configured: false };
}

/** Builds the local API server. Call `.listen({ host: '127.0.0.1', port })` to serve. */
export async function createServer(opts: ServerOptions = {}): Promise<FastifyInstance & { runs: RunManager }> {
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 2 * 1024 * 1024 }) as unknown as FastifyInstance & { runs: RunManager };
  const runs = new RunManager();
  app.decorate('runs', runs);

  // --- Local-only guard: DNS-rebinding (Host), cross-site (Origin), and JSON-only mutations.
  app.addHook('onRequest', async (req, reply) => {
    if (!LOOPBACK_HOSTS.has(hostnameOf(req.headers.host))) {
      return reply.code(403).send({ error: { code: 'PERMISSION_DENIED', message: 'KiroProof only accepts requests addressed to localhost' } });
    }
    const origin = req.headers.origin;
    if (origin && !isLoopbackOrigin(origin)) {
      return reply.code(403).send({ error: { code: 'PERMISSION_DENIED', message: 'Cross-origin requests are not allowed' } });
    }
    if (opts.readOnly && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.url.startsWith('/api/')) {
      return reply.code(403).send({ error: { code: 'PERMISSION_DENIED', message: 'This dashboard is in read-only mode', hint: 'It was started with --read-only, so runs and edits are disabled.' } });
    }
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.url.startsWith('/api/')) {
      const ct = String(req.headers['content-type'] ?? '');
      if (!ct.startsWith('application/json')) {
        return reply.code(415).send({ error: { code: 'INVALID_INPUT', message: 'State-changing requests must use Content-Type: application/json' } });
      }
    }
  });

  // Audit trail: every state-changing API request, with its outcome. Stored only in ~/.kiroproof/audit.jsonl.
  app.addHook('onResponse', async (req, reply) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) || !req.url.startsWith('/api/')) return;
    const route = (req.routeOptions?.url ?? req.url.split('?')[0] ?? '').slice(0, 200);
    const projectId = (req.params as { id?: string } | undefined)?.id;
    recordAudit({ source: 'dashboard', action: `${req.method} ${route}`, result: reply.statusCode, ...(projectId ? { project: String(projectId) } : {}) });
  });

  const project = (req: FastifyRequest) => {
    const { id } = req.params as { id: string };
    const p = getApprovedProject(String(id));
    if (!fs.existsSync(p.path)) throw new KiroProofError('PROJECT_NOT_FOUND', `Project folder no longer exists: ${p.path}`, 'Remove it from KiroProof or restore the folder.');
    return p;
  };
  const route = <T>(fn: (req: FastifyRequest, reply: FastifyReply) => Promise<T> | T) => async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      return await fn(req, reply);
    } catch (e) {
      return sendError(reply, e);
    }
  };

  app.get('/api/health', async () => ({ ok: true, version: KIROPROOF_VERSION }));

  app.get('/api/state', route(() => {
    const state = readState();
    return {
      version: KIROPROOF_VERSION,
      home: kiroproofHome(),
      projects: state.projects.map((p) => ({ ...projectSummary(p), name: configName(p.path) ?? p.name })).sort((a, b) => b.lastOpenedAt.localeCompare(a.lastOpenedAt)),
      activeProjectId: state.activeProjectId,
      preferences: state.preferences,
      exampleProjectPath: opts.exampleProjectPath && fs.existsSync(opts.exampleProjectPath) ? opts.exampleProjectPath : null,
    };
  }));

  app.put('/api/preferences', route((req) => {
    const body = parse(z.object({ theme: z.enum(['dark', 'light', 'system']).optional(), defaultHeadless: z.boolean().optional() }), req.body);
    return updatePreferences(body);
  }));

  app.post('/api/projects', route(async (req) => {
    const body = parse(z.object({ path: z.string().min(1).max(1000) }), req.body);
    const input = body.path.trim();
    // A public GitHub link is cloned into ~/.kiroproof/repos and then opened like any local folder.
    const gh = parseGitHubUrl(input);
    if (gh) {
      const { dir, reused } = await cloneGitHubRepo(gh);
      return { ...projectSummary(approveProject(dir, configName(dir) ?? `${gh.owner}/${gh.repo}`)), github: { ...gh, reused } };
    }
    return projectSummary(approveProject(input, configName(input)));
  }));

  app.post('/api/projects/:id/activate', route((req) => {
    const dir = project(req).path;
    return projectSummary(approveProject(dir, configName(dir)));
  }));

  app.delete('/api/projects/:id', route((req) => {
    const p = getApprovedProject((req.params as { id: string }).id);
    forgetProject(p.id);
    return { removed: p.id, note: 'The project folder and its evidence were not touched.' };
  }));

  app.get('/api/projects/:id', route((req) => {
    const p = project(req);
    if (!hasConfig(p.path)) {
      return { project: projectSummary(p), hasConfig: false, initPlan: planInit(p.path) };
    }
    const loaded = loadProject(p.path);
    const ids = listRunIds(p.path);
    const recent: RunReport[] = [];
    for (const id of ids.slice(0, 12)) {
      try {
        const r = readReport(p.path, id);
        if (r.status !== 'running') recent.push(r);
      } catch {
        /* skip corrupted */
      }
    }
    const latest = recent[0] ?? null;
    const latestReq = new Map(latest?.requirements.map((r) => [r.id, r.status]) ?? []);
    const latestTest = new Map(latest?.tests.map((t) => [t.id, t.status]) ?? []);
    return {
      project: { ...projectSummary(p), name: loaded.name },
      hasConfig: true,
      valid: loaded.valid,
      issues: loaded.issues,
      importWarnings: loaded.importWarnings,
      configHash: loaded.configHash,
      config: loaded.config
        ? {
            name: loaded.config.name,
            baseURL: loaded.config.baseURL,
            allowedOrigins: loaded.config.allowedOrigins,
            requirementSources: loaded.config.requirementSources,
            browser: loaded.config.browser,
            timeouts: loaded.config.timeouts,
            evidence: loaded.config.evidence,
            retries: loaded.config.retries,
            allowDestructive: loaded.config.allowDestructive,
          }
        : null,
      requirements: loaded.requirements.map((r) => ({
        ...r,
        latestStatus: latestReq.get(r.id) ?? (r.tests.length ? 'not-run' : 'untested'),
        criteria: criteriaStatus(r.acceptanceCriteria, r.tests, (id) => latestTest.get(id)),
        tests: r.tests.map((t) => ({ ...t, latestStatus: latestTest.get(t.id) ?? 'not-run' })),
        history: recent
          .slice(0, 10)
          .map((rep) => ({ runId: rep.runId, startedAt: rep.startedAt, status: rep.requirements.find((x) => x.id === r.id)?.status ?? null })),
      })),
      latestRunId: latest?.runId ?? null,
      activeRun: runs.get(p.id) ? { runId: runs.get(p.id)!.runId, startedAt: runs.get(p.id)!.startedAt } : null,
      repairs: repairsWithOutcome(p.path).slice(0, 20),
    };
  }));

  app.get('/api/projects/:id/init', route((req) => planInit(project(req).path)));
  app.post('/api/projects/:id/init', route((req) => {
    const body = parse(z.object({ name: z.string().min(1).max(120).optional(), baseURL: z.string().url().optional(), confirm: z.literal(true) }), req.body);
    return applyInit(project(req).path, { ...(body.name ? { name: body.name } : {}), ...(body.baseURL ? { baseURL: body.baseURL } : {}) });
  }));

  app.put('/api/projects/:id/settings', route((req) => {
    const p = project(req);
    const body = parse(
      z.object({
        name: z.string().min(1).max(120).optional(),
        baseURL: z.string().url().optional(),
        browser: z.object({ headless: z.boolean().optional(), viewport: z.object({ width: z.number().int(), height: z.number().int() }).optional() }).optional(),
        timeouts: z.object({ step: z.number().int().optional(), test: z.number().int().optional(), navigation: z.number().int().optional() }).optional(),
        evidence: z.object({ screenshots: z.enum(['on-failure', 'always', 'off']).optional(), trace: z.enum(['on-failure', 'always', 'off']).optional(), retainRuns: z.number().int().optional() }).optional(),
        retries: z.number().int().optional(),
      }),
      req.body,
    );
    const cfg = updateConfig(p.path, (raw) => {
      if (body.name) raw.name = body.name;
      if (body.baseURL) raw.baseURL = body.baseURL;
      if (body.retries !== undefined) raw.retries = body.retries;
      for (const key of ['browser', 'timeouts', 'evidence'] as const) {
        if (body[key]) raw[key] = { ...((raw[key] as object) ?? {}), ...body[key] };
      }
    });
    return { ok: true, config: { name: cfg.name, baseURL: cfg.baseURL, browser: cfg.browser, timeouts: cfg.timeouts, evidence: cfg.evidence, retries: cfg.retries } };
  }));

  const reqBody = z.object({
    id: idSchema,
    title: z.string().min(1).max(200),
    description: z.string().max(5000).default(''),
    category: categorySchema,
    priority: prioritySchema,
    acceptanceCriteria: z.array(z.string().max(1000)).max(50).optional(),
  });
  app.post('/api/projects/:id/requirements', route((req) => {
    const p = project(req);
    const body = parse(reqBody, req.body);
    upsertRequirement(p.path, body);
    return { ok: true, id: body.id, file: CONFIG_FILE };
  }));
  app.delete('/api/projects/:id/requirements/:reqId', route((req) => {
    const p = project(req);
    deleteRequirement(p.path, String((req.params as { reqId: string }).reqId));
    return { ok: true };
  }));

  app.post('/api/projects/:id/requirements/:reqId/suggestions', route((req) => {
    const p = project(req);
    const reqId = String((req.params as { reqId: string }).reqId);
    const loaded = loadProject(p.path);
    const r = loaded.requirements.find((x) => x.id === reqId);
    if (!r) throw new KiroProofError('REQUIREMENT_NOT_FOUND', `Requirement ${reqId} not found`);
    const taken = loaded.requirements.flatMap((x) => x.tests.map((t) => t.id));
    return { requirementId: reqId, ambiguities: r.ambiguities, suggestions: suggestTests(r, taken), note: 'Suggestions are rule-based templates with TODO placeholders. Accepted suggestions are added as skipped tests until you edit them.' };
  }));

  app.post('/api/projects/:id/requirements/:reqId/tests', route((req) => {
    const p = project(req);
    const reqId = String((req.params as { reqId: string }).reqId);
    const body = parse(z.object({ tests: z.array(z.unknown()).min(1).max(20), markSkipped: z.boolean().default(true) }), req.body);
    const tests = body.tests.map((t) => {
      const { suggested: _s, rationale: _r, ...rest } = (t ?? {}) as Record<string, unknown>;
      const candidate = body.markSkipped ? { ...rest, skip: 'Suggested by KiroProof — replace TODO locators, then remove "skip"' } : rest;
      return parse(testSchema, candidate);
    });
    const loaded = loadProject(p.path);
    const r = loaded.requirements.find((x) => x.id === reqId);
    if (!r) throw new KiroProofError('REQUIREMENT_NOT_FOUND', `Requirement ${reqId} not found`);
    addTestsToRequirement(p.path, reqId, tests, { id: r.id, title: r.title, description: r.description, category: r.category, priority: r.priority, acceptanceCriteria: r.acceptanceCriteria, source: r.source });
    return { ok: true, added: tests.map((t) => t.id) };
  }));

  // Optional AI drafting (needs ANTHROPIC_API_KEY). Drafts are validated by KiroProof and saved as skipped tests.
  app.get('/api/audit', route(() => ({ readOnly: !!opts.readOnly, entries: readAudit(200) })));
  app.get('/api/ai/status', route(() => ({ configured: aiConfigured(), provider: aiProvider(), model: aiConfigured() ? aiModel() : null, note: aiDataNote() })));
  app.post('/api/projects/:id/requirements/:reqId/ai-tests', route(async (req) => {
    const p = project(req);
    const reqId = String((req.params as { reqId: string }).reqId);
    const loaded = loadProject(p.path);
    if (!loaded.config) throw new KiroProofError('CONFIG_INVALID', 'Fix kiroproof.config.json first.');
    const r = loaded.requirements.find((x) => x.id === reqId);
    if (!r) throw new KiroProofError('REQUIREMENT_NOT_FOUND', `Requirement ${reqId} not found`);
    const inventory = await collectPageInventory(loaded.config.baseURL).catch(() => []);
    const example = loaded.requirements.flatMap((x) => x.tests).find((t) => !t.skip) ?? null;
    const result = await draftTestsWithAi({ id: r.id, title: r.title, description: r.description, acceptanceCriteria: r.acceptanceCriteria }, inventory, example);
    const existing = new Set(loaded.requirements.flatMap((x) => x.tests.map((t) => t.id)));
    let n = 1;
    const nextId = () => {
      while (existing.has(`${r.id}-AI-${n}`)) n++;
      const id = `${r.id}-AI-${n}`;
      existing.add(id);
      return id;
    };
    const tests = result.drafts.map((d) =>
      parse(testSchema, {
        id: nextId(),
        name: d.name,
        expected: d.expected,
        ...(d.criteria.length ? { criteria: d.criteria } : {}),
        tags: ['ai-draft'],
        skip: `AI draft (${result.model}) — review the steps, then remove "skip". Not counted until reviewed.`,
        steps: d.steps,
      }),
    );
    if (tests.length) addTestsToRequirement(p.path, reqId, tests, { id: r.id, title: r.title, description: r.description, category: r.category, priority: r.priority, acceptanceCriteria: r.acceptanceCriteria, source: r.source });
    return { model: result.model, added: tests.map((t) => t.id), rejected: result.rejected, inventorySize: inventory.length };
  }));

  app.get('/api/projects/:id/import/candidates', route((req) => {
    const p = project(req);
    const loaded = loadProject(p.path);
    return findRequirementSources(p.path, loaded.config?.requirementSources ?? []);
  }));
  app.post('/api/projects/:id/import/preview', route((req) => {
    const p = project(req);
    const body = parse(z.object({ path: z.string().min(1).max(500) }), req.body);
    const file = resolveInside(p.path, body.path);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new KiroProofError('PROJECT_NOT_FOUND', `File not found in project: ${body.path}`);
    if (fs.statSync(file).size > 1_000_000) throw new KiroProofError('INVALID_INPUT', 'Requirements files larger than 1 MB are not supported');
    return parseRequirementsSource(body.path.replace(/\\/g, '/'), fs.readFileSync(file, 'utf8'));
  }));
  app.post('/api/projects/:id/import', route((req) => {
    const p = project(req);
    const body = parse(z.object({ path: z.string().min(1).max(500) }), req.body);
    const rel = body.path.replace(/\\/g, '/');
    const file = resolveInside(p.path, rel);
    parseRequirementsSource(rel, fs.readFileSync(file, 'utf8'));
    addRequirementSource(p.path, rel);
    return { ok: true, source: rel };
  }));

  app.get('/api/projects/:id/runs', route((req) => listRuns(project(req).path)));
  app.get('/api/projects/:id/runs/active', route((req) => {
    const p = project(req);
    const a = runs.get(p.id);
    return a ? { runId: a.runId, startedAt: a.startedAt, events: a.events } : null;
  }));
  app.post('/api/projects/:id/runs', route(async (req) => {
    const p = project(req);
    const body = parse(z.object({ testIds: z.array(idSchema).max(500).optional(), label: z.string().max(120).optional() }), req.body);
    const { runId } = await runs.start(p.id, p.path, { ...(body.testIds ? { testIds: body.testIds } : {}), ...(body.label ? { label: body.label } : {}) });
    return { runId };
  }));
  app.post('/api/projects/:id/runs/:runId/cancel', route((req) => {
    const p = project(req);
    const runId = assertRunId(String((req.params as { runId: string }).runId));
    if (!runs.cancel(p.id, runId)) throw new KiroProofError('RUN_NOT_FOUND', `Run ${runId} is not active`);
    return { cancelling: runId };
  }));
  app.get('/api/projects/:id/runs/:runId', route((req) => readReport(project(req).path, assertRunId(String((req.params as { runId: string }).runId)))));
  app.delete('/api/projects/:id/runs/:runId', route((req) => {
    const p = project(req);
    const runId = assertRunId(String((req.params as { runId: string }).runId));
    if (runs.get(p.id)?.runId === runId) throw new KiroProofError('RUN_IN_PROGRESS', 'Cannot delete an active run');
    deleteRun(p.path, runId);
    return { deleted: runId };
  }));
  app.post('/api/projects/:id/retention', route((req) => {
    const p = project(req);
    const body = parse(z.object({ keep: z.number().int().min(1).max(1000) }), req.body);
    if (runs.get(p.id)) throw new KiroProofError('RUN_IN_PROGRESS', 'Wait for the active run to finish before cleaning up');
    return { deleted: applyRetention(p.path, body.keep) };
  }));
  app.get('/api/projects/:id/runs/:runId/files/*', route(async (req, reply) => {
    const p = project(req);
    const runId = assertRunId(String((req.params as { runId: string }).runId));
    const rel = String((req.params as { '*': string })['*'] ?? '');
    const file = evidencePath(p.path, runId, rel);
    reply.header('content-type', evidenceContentType(file));
    reply.header('x-content-type-options', 'nosniff');
    if (file.endsWith('.html')) reply.header('content-security-policy', "default-src 'none'; img-src data:; style-src 'unsafe-inline'");
    if (file.endsWith('.zip')) reply.header('content-disposition', `attachment; filename="${path.basename(file)}"`);
    return reply.send(fs.createReadStream(file));
  }));
  // PDF export of the HTML report, rendered on first request and cached next to it in the run folder.
  app.get('/api/projects/:id/runs/:runId/report.pdf', route(async (req, reply) => {
    const p = project(req);
    const runId = assertRunId(String((req.params as { runId: string }).runId));
    const html = evidencePath(p.path, runId, 'report.html');
    const pdf = path.join(path.dirname(html), 'report.pdf');
    if (!fs.existsSync(pdf)) await renderReportPdf(html, pdf);
    reply.header('content-type', 'application/pdf');
    reply.header('content-disposition', `attachment; filename="kiroproof-${runId}.pdf"`);
    return reply.send(fs.createReadStream(pdf));
  }));
  app.get('/api/projects/:id/compare', route((req) => {
    const p = project(req);
    const q = parse(z.object({ base: z.string(), head: z.string() }), req.query);
    return compareRuns(readReport(p.path, assertRunId(q.base)), readReport(p.path, assertRunId(q.head)));
  }));
  app.get('/api/projects/:id/repairs', route((req) => repairsWithOutcome(project(req).path)));

  // Server-Sent Events with real engine events; replays the active run so late subscribers catch up.
  app.get('/api/projects/:id/events', async (req, reply) => {
    let p: ProjectEntry;
    try {
      p = project(req);
    } catch (e) {
      return sendError(reply, e);
    }
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    const send = (e: unknown) => res.write(`data: ${JSON.stringify(e)}\n\n`);
    const active = runs.get(p.id);
    if (active) for (const e of active.events) send(e);
    const off = runs.subscribe(p.id, send);
    const ping = setInterval(() => res.write(': ping\n\n'), 15_000);
    req.raw.on('close', () => {
      clearInterval(ping);
      off();
    });
  });

  app.get('/api/integrations', route((req) => {
    const q = parse(z.object({ projectId: z.string().optional() }), req.query);
    const cli = opts.cliEntry ?? null;
    let projectPath: string | null = null;
    let kiro: { file: string; configured: boolean } | null = null;
    if (q.projectId) {
      try {
        projectPath = getApprovedProject(q.projectId).path;
        kiro = kiroMcpConfigured(projectPath);
      } catch {
        /* unknown project */
      }
    }
    const snippet = cli
      ? {
          mcpServers: {
            kiroproof: {
              command: 'node',
              args: [cli, 'mcp', '--project', projectPath ?? '<absolute path to your project>'],
              disabled: false,
              autoApprove: ['get_project_status', 'list_requirements', 'get_latest_report', 'get_test_details', 'get_failure_evidence', 'compare_runs'],
            },
          },
        }
      : null;
    return {
      cliEntry: cli,
      cliBuilt: cli ? fs.existsSync(cli) : false,
      node: process.version,
      launchCommand: cli ? `node "${cli}" mcp --project "${projectPath ?? '<project>'}"` : 'kiroproof mcp --project <project>',
      snippet,
      kiro,
      activity: readMcpActivity().slice(0, 20),
      tools: [
        { name: 'run_verification', description: 'Run the suite (or selected tests) in Chromium and record evidence.' },
        { name: 'get_latest_report', description: 'Latest run status, coverage and failures.' },
        { name: 'get_test_details', description: 'Steps, expected/actual and evidence for one test.' },
        { name: 'get_failure_evidence', description: 'Failure, reproduction steps, console errors and screenshot image.' },
        { name: 'list_requirements', description: 'Requirements, tests, ambiguity flags and latest status.' },
        { name: 'get_project_status', description: 'Config validity, recent history and repair outcomes.' },
        { name: 'compare_runs', description: 'What changed between two runs.' },
        { name: 'record_repair_attempt', description: 'Log a fix; outcome comes from the next run.' },
      ],
    };
  }));

  // Dashboard static files with SPA fallback.
  if (opts.dashboardDir && fs.existsSync(path.join(opts.dashboardDir, 'index.html'))) {
    await app.register(fastifyStatic, { root: opts.dashboardDir, prefix: '/' });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/')) return reply.type('text/html').sendFile('index.html');
      return reply.code(404).send({ error: { code: 'INVALID_INPUT', message: `No route ${req.method} ${req.url.split('?')[0]}` } });
    });
  }

  app.addHook('onClose', async () => runs.cancelAll());
  return app;
}
