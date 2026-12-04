import fs from 'node:fs';
import path from 'node:path';
import { chromium, firefox, webkit, errors as pwErrors, type Browser, type BrowserContext, type Page } from 'playwright';
import {
  KIROPROOF_VERSION,
  KiroProofError,
  applyRetention,
  coverageOf,
  listRunIds,
  loadValidProject,
  newRunId,
  overallStatus,
  redact,
  redactUrl,
  requirementStatus,
  criteriaStatus,
  runDir as runDirOf,
  safeFileName,
  summarizeTests,
  toPosix,
  toSummaryRecord,
  gitSource,
  sha256File,
  writeFileAtomic,
  writeJsonAtomic,
  type A11yViolation,
  type PerformanceMetrics,
  type VisualResult,
  type Attempt,
  type ConsoleEntry,
  type Evidence,
  type FailureInfo,
  type KiroProofConfig,
  type NetworkFailure,
  type RequirementResult,
  type RunError,
  type RunReport,
  type StepResult,
  type TestDefinition,
  type TestResult,
} from '@kiroproof/core';
import { renderHtmlReport } from '@kiroproof/report-generator';
import { sendNotification } from './notify.js';
import { compareImages } from './visual.js';
import { suggestLocators } from './heal.js';
import { StepFailure, describeStep, executeStep, measurePerformance, valueIsSecret } from './steps.js';

export type RunEvent =
  | { type: 'run-started'; runId: string; total: number; tests: { id: string; name: string; requirementId: string }[]; startedAt: string }
  | { type: 'test-started'; runId: string; testId: string; attempt: number; index: number }
  | { type: 'step-finished'; runId: string; testId: string; step: StepResult }
  | { type: 'test-finished'; runId: string; test: TestResult; completed: number; total: number }
  | { type: 'log'; runId: string; level: 'info' | 'warn' | 'error'; message: string; at: string }
  | { type: 'run-finished'; runId: string; status: RunReport['status']; summary: RunReport['summary']; durationMs: number };

export interface RunOptions {
  projectDir: string;
  testIds?: string[];
  label?: string;
  trigger?: RunReport['trigger'];
  signal?: AbortSignal;
  onEvent?: (e: RunEvent) => void;
  /** Overrides config.browser.headless (e.g. `--headed`). */
  headless?: boolean;
  /** Overrides config.browser.name (e.g. `--browser firefox`). */
  browser?: BrowserName;
  /** Replace visual baselines with the current screenshots instead of comparing (`--update-baselines`). */
  updateBaselines?: boolean;
  /** Called synchronously with the run ID as soon as it is allocated. */
  onRunId?: (runId: string) => void;
}

interface PlannedTest {
  test: TestDefinition;
  requirementId: string;
}

const now = () => new Date().toISOString();

function classify(err: unknown): StepFailure {
  if (err instanceof StepFailure) return err;
  const msg = err instanceof Error ? err.message : String(err);
  const firstLine = redact(msg.split('\n').filter((l) => l.trim() && !l.includes('=====')).slice(0, 3).join(' ').replace(/\s+/g, ' ').slice(0, 600));
  if (err instanceof pwErrors.TimeoutError) return new StepFailure(firstLine, 'timeout', undefined, 'timed out');
  if (/net::ERR_|ECONNREFUSED|ECONNRESET|NS_ERROR/.test(msg)) return new StepFailure(firstLine, 'navigation', undefined, undefined, true);
  if (/Target (page, context or browser )?(has been )?closed|Browser has been closed|browser has disconnected/i.test(msg)) {
    return new StepFailure(firstLine, 'browser', undefined, undefined, true);
  }
  if (/strict mode violation/i.test(msg)) {
    return new StepFailure(firstLine, 'assertion', 'exactly one matching element', 'multiple elements matched — use a more specific locator');
  }
  return new StepFailure(firstLine, 'internal');
}

function scopeFor(test: TestDefinition, baseURL: string): string {
  const asserts = test.steps.filter((s) => s.action.startsWith('expect') || s.action === 'checkAccessibility').map(describeStep);
  const reload = test.steps.some((s) => s.action === 'reload');
  const parts = [
    `Verifies in a fresh Chromium profile against ${baseURL} that: ${asserts.length ? asserts.join('; ') : 'the steps complete without error (no explicit assertions)'}.`,
  ];
  if (reload) parts.push('A reload check shows data survives a page reload in the same browser profile; it does not prove server-side or cross-device persistence.');
  if (test.steps.some((s) => s.action === 'checkAccessibility')) parts.push('axe-core catches common accessibility issues; it is not a complete accessibility audit.');
  parts.push('Behavior outside these steps, other browsers and other data states are not covered.');
  return parts.join(' ');
}

async function preflight(baseURL: string, timeout: number): Promise<RunError | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.min(timeout, 10_000));
  try {
    await fetch(baseURL, { method: 'GET', signal: ctrl.signal, redirect: 'manual' });
    return null;
  } catch (e) {
    return {
      code: 'APP_UNREACHABLE',
      message: `Could not reach ${baseURL} (${(e as Error).name === 'AbortError' ? 'timed out' : ((e as { cause?: { code?: string } }).cause?.code ?? (e as Error).message)})`,
      hint: 'Start your application (e.g. "npm run dev") and check that baseURL in kiroproof.config.json matches its address.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export type BrowserName = 'chromium' | 'firefox' | 'webkit';
const BROWSERS = { chromium, firefox, webkit } as const;
const LABEL: Record<BrowserName, string> = { chromium: 'Chromium', firefox: 'Firefox', webkit: 'WebKit' };

async function launch(name: BrowserName, headless: boolean): Promise<Browser> {
  try {
    return await BROWSERS[name].launch({ headless });
  } catch (e) {
    const msg = (e as Error).message;
    if (/Executable doesn't exist|browserType.launch: .*not found|install/i.test(msg)) {
      throw new KiroProofError('BROWSER_MISSING', `${LABEL[name]} for Playwright is not installed`, `Run: npx playwright install ${name}`);
    }
    throw new KiroProofError('BROWSER_CRASHED', `Could not launch ${LABEL[name]}: ${redact(msg.split('\n')[0] ?? msg)}`, 'Run "kiroproof doctor" to diagnose.');
  }
}

/**
 * Runs verification for a project and writes `.kiroproof/runs/<runId>/`.
 * Config/selection problems throw KiroProofError before a run exists; environment problems
 * (app down, browser missing) produce a recorded run with status "error".
 */
export async function runVerification(opts: RunOptions): Promise<RunReport> {
  const project = loadValidProject(opts.projectDir);
  const config = project.config;
  const planned: PlannedTest[] = [];
  for (const r of project.requirements) for (const t of r.tests) planned.push({ test: t, requirementId: r.id });
  let selected = planned;
  if (opts.testIds && opts.testIds.length) {
    const want = new Set(opts.testIds);
    const known = new Set(planned.map((p) => p.test.id));
    const unknown = [...want].filter((id) => !known.has(id));
    if (unknown.length) {
      throw new KiroProofError('TEST_NOT_FOUND', `Unknown test ID(s): ${unknown.join(', ')}`, `Available: ${[...known].join(', ') || '(none)'}`);
    }
    selected = planned.filter((p) => want.has(p.test.id));
  }
  if (selected.length === 0) {
    throw new KiroProofError('NO_TESTS', 'There are no tests to run', 'Add tests to a requirement in kiroproof.config.json, or accept suggested tests in the dashboard.');
  }

  const previousRunId = listRunIds(project.dir)[0];
  const source = gitSource(project.dir);
  const runId = newRunId();
  opts.onRunId?.(runId);
  const dir = runDirOf(project.dir, runId);
  for (const sub of ['screenshots', 'traces', 'logs']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
  const logFile = path.join(dir, 'logs', 'run.log');
  const startedAt = now();
  const t0 = Date.now();
  const emit = (e: RunEvent) => {
    try {
      opts.onEvent?.(e);
    } catch {
      /* a broken listener must not break the run */
    }
  };
  const log = (level: 'info' | 'warn' | 'error', message: string) => {
    const at = now();
    const clean = redact(message);
    fs.appendFileSync(logFile, `${at} [${level}] ${clean}\n`);
    emit({ type: 'log', runId, level, message: clean, at });
  };

  const headless = opts.headless ?? config.browser.headless;
  const browserName: BrowserName = opts.browser ?? config.browser.name;
  const results = new Map<string, TestResult>();
  const notRun = (p: PlannedTest, reason?: string): TestResult => ({
    id: p.test.id,
    name: p.test.name,
    requirementId: p.requirementId,
    ...(p.test.description ? { description: p.test.description } : {}),
    ...(p.test.expected ? { expected: p.test.expected } : {}),
    status: 'not-run',
    ...(reason ? { skipReason: reason } : {}),
    flaky: false,
    durationMs: 0,
    steps: p.test.steps.map((s, i) => ({ index: i, action: s.action, summary: describeStep(s), status: 'not-run', durationMs: 0 })),
    attempts: [],
    evidence: [],
    console: [],
    network: [],
    reproduction: [],
    scope: scopeFor(p.test, config.baseURL),
  });

  const base: Omit<RunReport, 'status' | 'summary' | 'coverage' | 'requirements' | 'tests' | 'durationMs'> = {
    schemaVersion: 1,
    runId,
    ...(opts.label ? { label: opts.label.slice(0, 120) } : {}),
    trigger: opts.trigger ?? 'api',
    project: { name: config.name, baseURL: config.baseURL },
    configHash: project.configHash,
    selection: { testIds: opts.testIds?.length ? opts.testIds : null },
    startedAt,
    environment: { kiroproofVersion: KIROPROOF_VERSION, node: process.version, platform: `${process.platform}-${process.arch}`, browser: browserName, headless },
    ...(previousRunId ? { previousRunId } : {}),
    ...(source ? { source } : {}),
  };

  const buildReport = (status: RunReport['status'], runError?: RunError): RunReport => {
    const tests = planned.filter((p) => selected.includes(p)).map((p) => results.get(p.test.id) ?? notRun(p));
    const statusById = new Map(tests.map((t) => [t.id, t.status]));
    const requirements: RequirementResult[] = project.requirements.map((r) => {
      const ids = r.tests.map((t) => t.id);
      const inRun = ids.filter((id) => statusById.has(id));
      return {
        id: r.id,
        title: r.title,
        category: r.category,
        priority: r.priority,
        source: r.source,
        testIds: ids,
        status: ids.length === 0 ? 'untested' : inRun.length === 0 ? 'not-run' : requirementStatus(ids.map((id) => statusById.get(id) ?? 'not-run')),
        ...(r.acceptanceCriteria.length ? { criteria: criteriaStatus(r.acceptanceCriteria, r.tests, (id) => statusById.get(id)) } : {}),
      };
    });
    const summary = summarizeTests(tests);
    return {
      ...base,
      status,
      ...(runError ? { runError } : {}),
      ...(status !== 'running' ? { finishedAt: now() } : {}),
      durationMs: Date.now() - t0,
      summary,
      coverage: coverageOf(requirements, tests),
      requirements,
      tests,
    };
  };

  writeJsonAtomic(path.join(dir, 'report.json'), buildReport('running'));
  emit({ type: 'run-started', runId, total: selected.length, tests: selected.map((p) => ({ id: p.test.id, name: p.test.name, requirementId: p.requirementId })), startedAt });
  log('info', `Run ${runId} started: ${selected.length} test(s) against ${config.baseURL} (${opts.trigger ?? 'api'})`);

  let runError: RunError | undefined;
  let browser: Browser | null = null;
  const onAbort = () => {
    log('warn', 'Cancellation requested; closing browser');
    void browser?.close().catch(() => undefined);
  };
  opts.signal?.addEventListener('abort', onAbort, { once: true });

  try {
    runError = (await preflight(config.baseURL, config.timeouts.navigation)) ?? undefined;
    if (runError) log('error', runError.message);
    if (!runError) {
      try {
        browser = await launch(browserName, headless);
        base.environment.browserVersion = browser.version();
        log('info', `Launched ${LABEL[browserName]} ${browser.version()} (${headless ? 'headless' : 'headed'})`);
      } catch (e) {
        const err = e instanceof KiroProofError ? e : new KiroProofError('BROWSER_CRASHED', String(e));
        runError = { code: err.code, message: err.message, ...(err.hint ? { hint: err.hint } : {}) };
        log('error', err.message);
      }
    }
    let completed = 0;
    for (const [index, p] of selected.entries()) {
      if (runError) break;
      if (opts.signal?.aborted) break;
      if (p.test.skip) {
        const reason = typeof p.test.skip === 'string' ? p.test.skip : 'Marked "skip" in the configuration';
        results.set(p.test.id, { ...notRun(p), status: 'skipped', skipReason: reason });
      } else if (p.test.destructive && !config.allowDestructive) {
        results.set(p.test.id, { ...notRun(p), status: 'skipped', skipReason: 'Destructive test skipped: set "allowDestructive": true in the config to run it' });
      } else {
        if (!browser || !browser.isConnected()) {
          log('warn', 'Browser not connected; relaunching');
          try {
            browser = await launch(browserName, headless);
          } catch (e) {
            const err = e as KiroProofError;
            runError = { code: err.code ?? 'BROWSER_CRASHED', message: err.message, ...(err.hint ? { hint: err.hint } : {}) };
            break;
          }
        }
        const result = await runTestWithRetries(browser, p, index, config, dir, runId, opts, emit, log);
        if (opts.signal?.aborted && result.status !== 'passed') {
          results.set(p.test.id, notRun(p, 'Run was cancelled'));
          break;
        }
        results.set(p.test.id, result);
      }
      completed++;
      emit({ type: 'test-finished', runId, test: results.get(p.test.id)!, completed, total: selected.length });
    }
  } catch (e) {
    const err = e instanceof Error ? e : new Error(String(e));
    runError = { code: 'INTERNAL', message: redact(err.message), hint: 'See logs/run.log in the run directory.' };
    log('error', `${err.message}\n${err.stack ?? ''}`);
  } finally {
    opts.signal?.removeEventListener('abort', onAbort);
    await browser?.close().catch(() => undefined);
  }

  const cancelled = !!opts.signal?.aborted;
  const summary = summarizeTests(selected.map((p) => results.get(p.test.id) ?? notRun(p)));
  const status = overallStatus(summary, { ...(runError ? { runError } : {}), cancelled });
  const report = buildReport(status, runError);
  writeJsonAtomic(path.join(dir, 'report.json'), report);
  // Fingerprint of the finished report, so later edits to report.json can be detected.
  writeJsonAtomic(path.join(dir, 'summary.json'), { ...toSummaryRecord(report), reportSha256: sha256File(path.join(dir, 'report.json')) });
  try {
    writeFileAtomic(
      path.join(dir, 'report.html'),
      renderHtmlReport(report, {
        readEvidence: (rel) => {
          try {
            return fs.readFileSync(path.join(dir, rel));
          } catch {
            return null;
          }
        },
      }),
    );
  } catch (e) {
    log('error', `Could not write report.html: ${(e as Error).message}`);
  }
  log('info', `Run ${runId} finished: ${status} (${summary.passed} passed, ${summary.failed} failed, ${summary.error} error, ${summary.skipped} skipped, ${summary.notRun} not run)`);
  emit({ type: 'run-finished', runId, status, summary, durationMs: report.durationMs });
  if (config.notifications && (config.notifications.on as string[]).includes(status)) {
    const url = process.env[config.notifications.webhookEnv];
    if (url) await sendNotification(url, report, (level, msg) => log(level, msg));
    else log('warn', `Notification skipped: ${config.notifications.webhookEnv} is not set`);
  }
  try {
    applyRetention(project.dir, config.evidence.retainRuns);
  } catch {
    /* retention is best-effort */
  }
  return report;
}

async function runTestWithRetries(
  browser: Browser,
  p: PlannedTest,
  index: number,
  config: KiroProofConfig,
  dir: string,
  runId: string,
  opts: RunOptions,
  emit: (e: RunEvent) => void,
  log: (l: 'info' | 'warn' | 'error', m: string) => void,
): Promise<TestResult> {
  const attempts: Attempt[] = [];
  let last: TestResult | null = null;
  for (let attempt = 1; attempt <= config.retries + 1; attempt++) {
    emit({ type: 'test-started', runId, testId: p.test.id, attempt, index });
    log('info', `▶ ${p.test.id} ${p.test.name}${attempt > 1 ? ` (attempt ${attempt})` : ''}`);
    last = await runTestOnce(browser, p, attempt, config, dir, runId, opts, emit, log);
    attempts.push({ attempt, status: last.status, durationMs: last.durationMs, ...(last.failure ? { failure: last.failure } : {}) });
    log(last.status === 'passed' ? 'info' : 'error', `${last.status === 'passed' ? '✓' : '✕'} ${p.test.id} ${last.status}${last.failure ? `: ${last.failure.message}` : ''}`);
    if (last.status === 'passed' || opts.signal?.aborted) break;
    if (!last.failure?.transient) break; // only transient failures are retried
    if (attempt <= config.retries) log('warn', `${p.test.id} failed with a transient error; retrying (${attempt}/${config.retries})`);
  }
  return { ...last!, attempts, flaky: last!.status === 'passed' && attempts.length > 1 };
}

async function runTestOnce(
  browser: Browser,
  p: PlannedTest,
  attempt: number,
  config: KiroProofConfig,
  dir: string,
  runId: string,
  opts: RunOptions,
  emit: (e: RunEvent) => void,
  log: (l: 'info' | 'warn' | 'error', m: string) => void,
): Promise<TestResult> {
  const { test } = p;
  const startedAt = now();
  const t0 = Date.now();
  const evidence: Evidence[] = [];
  const consoleEntries: ConsoleEntry[] = [];
  const network: NetworkFailure[] = [];
  const steps: StepResult[] = test.steps.map((s, i) => ({ index: i, action: s.action, summary: describeStep(s), status: 'not-run', durationMs: 0 }));
  let failure: FailureInfo | undefined;
  let a11y: TestResult['accessibility'];
  let perf: TestResult['performance'];
  const visual: VisualResult[] = [];
  const hasSecrets = test.steps.some(valueIsSecret);
  // Traces record typed values, so they are disabled for tests that type secrets.
  const traceMode = hasSecrets ? 'off' : config.evidence.trace;
  const suffix = attempt > 1 ? `-a${attempt}` : '';
  const fileBase = safeFileName(test.id) + suffix;
  const allowedOrigins = new Set([new URL(config.baseURL).origin, ...config.allowedOrigins.map((o) => new URL(o).origin)]);

  let context: BrowserContext | null = null;
  let page: Page | null = null;
  let shotCounter = 0;

  const addEvidence = (e: Omit<Evidence, 'id' | 'runId' | 'testId' | 'createdAt'>) => {
    let bytes: number | undefined;
    try {
      bytes = fs.statSync(path.join(dir, e.path)).size;
    } catch {
      /* ignore */
    }
    evidence.push({ ...e, id: `${test.id}${suffix}-${evidence.length + 1}`, runId, testId: test.id, createdAt: now(), ...(bytes !== undefined ? { bytes } : {}) });
  };
  const takeScreenshot = async (name: string, description: string, fullPage?: boolean, stepIndex?: number) => {
    if (!page || page.isClosed()) return;
    const rel = toPosix(path.join('screenshots', `${fileBase}-${String(++shotCounter).padStart(2, '0')}-${safeFileName(name)}.png`));
    try {
      await page.screenshot({ path: path.join(dir, rel), fullPage: fullPage ?? false, mask: [page.locator('input[type="password"]')], timeout: 10_000 });
      addEvidence({ type: 'screenshot', path: rel, contentType: 'image/png', description, ...(stepIndex !== undefined ? { stepIndex } : {}) });
    } catch (e) {
      log('warn', `Screenshot failed for ${test.id}: ${(e as Error).message.split('\n')[0]}`);
    }
  };

  try {
    context = await browser.newContext({
      viewport: config.browser.viewport,
      baseURL: config.baseURL,
      acceptDownloads: false,
      serviceWorkers: 'block',
    });
    context.setDefaultTimeout(config.timeouts.step);
    context.setDefaultNavigationTimeout(config.timeouts.navigation);
    await context.route('**/*', async (route) => {
      const req = route.request();
      if (req.isNavigationRequest() && req.frame() === req.frame().page().mainFrame()) {
        let origin = '';
        try {
          origin = new URL(req.url()).origin;
        } catch {
          /* ignore */
        }
        if (!allowedOrigins.has(origin) && !req.url().startsWith('about:')) {
          log('warn', `Blocked navigation outside allowed origins: ${redactUrl(req.url())}`);
          return route.abort('blockedbyclient');
        }
      }
      return route.continue();
    });
    if (traceMode !== 'off') await context.tracing.start({ screenshots: true, snapshots: true });
    page = await context.newPage();
    page.on('console', (msg) => {
      const type = msg.type();
      if ((type === 'error' || type === 'warning') && consoleEntries.length < 100) {
        const loc = msg.location();
        consoleEntries.push({ type: type === 'warning' ? 'warning' : 'error', text: redact(msg.text()).slice(0, 2000), ...(loc.url ? { url: redactUrl(loc.url) } : {}), at: now() });
      }
    });
    page.on('pageerror', (err) => {
      if (consoleEntries.length < 100) consoleEntries.push({ type: 'pageerror', text: redact(err.message).slice(0, 2000), at: now() });
    });
    page.on('requestfailed', (req) => {
      const f = req.failure()?.errorText ?? 'failed';
      if (network.length < 100 && f !== 'net::ERR_ABORTED') network.push({ method: req.method(), url: redactUrl(req.url()), failure: f, at: now() });
    });
    page.on('response', (resp) => {
      if (resp.status() >= 400 && network.length < 100) network.push({ method: resp.request().method(), url: redactUrl(resp.url()), status: resp.status(), at: now() });
    });

    const ctx = {
      page,
      context,
      baseURL: config.baseURL,
      stepTimeout: config.timeouts.step,
      navigationTimeout: config.timeouts.navigation,
      ...(opts.signal ? { signal: opts.signal } : {}),
      takeScreenshot: (name: string, description: string, fullPage?: boolean) => takeScreenshot(name, description, fullPage),
      recordA11y: async (violations: A11yViolation[], failOn: string[]) => {
        a11y = { violations: [...(a11y?.violations ?? []), ...violations], failOn };
        const rel = toPosix(path.join('logs', `${fileBase}-accessibility.json`));
        writeJsonAtomic(path.join(dir, rel), { testId: test.id, failOn, violations });
        if (!evidence.some((e) => e.path === rel)) addEvidence({ type: 'accessibility', path: rel, contentType: 'application/json', description: `axe-core results (${violations.length} violation(s))` });
      },
      recordPerformance: async (m: PerformanceMetrics) => {
        perf = m;
      },
      visualCheck: async (name: string, png: Buffer, maxDiffRatio: number, threshold: number): Promise<VisualResult> => {
        const engine = opts.browser ?? config.browser.name;
        const projectRoot = path.resolve(opts.projectDir);
        const baseDir = path.join(projectRoot, '.kiroproof', 'baselines', engine);
        // Baselines are per browser engine and per test (not per retry attempt).
        const rel = toPosix(path.join('.kiroproof', 'baselines', engine, `${safeFileName(test.id)}-${name}.png`));
        const file = path.join(projectRoot, rel);
        let res: VisualResult;
        if (!fs.existsSync(file) || opts.updateBaselines) {
          const existed = fs.existsSync(file);
          fs.mkdirSync(baseDir, { recursive: true });
          fs.writeFileSync(file, png);
          res = { name, status: existed ? 'updated' : 'created', maxDiffRatio, baseline: rel };
        } else {
          const cmp = compareImages(fs.readFileSync(file), png, threshold);
          const status: VisualResult['status'] = !cmp.sameSize ? 'size-changed' : cmp.diffRatio > maxDiffRatio ? 'changed' : 'matched';
          res = { name, status, diffRatio: Math.round(cmp.diffRatio * 1e5) / 1e5, maxDiffRatio, baseline: rel };
          if (status !== 'matched') {
            const actualRel = toPosix(path.join('screenshots', `${fileBase}-${name}-actual.png`));
            fs.mkdirSync(path.join(dir, 'screenshots'), { recursive: true });
            fs.writeFileSync(path.join(dir, actualRel), png);
            addEvidence({ type: 'screenshot', path: actualRel, contentType: 'image/png', description: `Visual check "${name}": current screenshot` });
            res.actual = actualRel;
            if (cmp.diffPng) {
              const diffRel = toPosix(path.join('screenshots', `${fileBase}-${name}-diff.png`));
              fs.writeFileSync(path.join(dir, diffRel), cmp.diffPng);
              addEvidence({ type: 'screenshot', path: diffRel, contentType: 'image/png', description: `Visual check "${name}": changed pixels in red (${(cmp.diffRatio * 100).toFixed(2)}%)` });
              res.diff = diffRel;
            }
          }
        }
        visual.push(res);
        return res;
      },
    };

    const deadline = t0 + config.timeouts.test;
    for (let i = 0; i < test.steps.length; i++) {
      const step = test.steps[i]!;
      const s0 = Date.now();
      if (opts.signal?.aborted) break;
      try {
        if (Date.now() > deadline) throw new StepFailure(`Test exceeded its ${config.timeouts.test} ms timeout`, 'timeout', `finish within ${config.timeouts.test} ms`, 'still running');
        await executeStep(ctx, step);
        steps[i] = { ...steps[i]!, status: 'passed', durationMs: Date.now() - s0 };
        emit({ type: 'step-finished', runId, testId: test.id, step: steps[i]! });
      } catch (err) {
        const f = classify(err);
        const status = f.kind === 'assertion' || f.kind === 'timeout' || f.kind === 'navigation' ? 'failed' : 'error';
        steps[i] = { ...steps[i]!, status, durationMs: Date.now() - s0, error: f.message };
        emit({ type: 'step-finished', runId, testId: test.id, step: steps[i]! });
        failure = {
          stepIndex: i,
          action: step.action,
          stepSummary: steps[i]!.summary,
          message: f.message,
          ...(f.expected ? { expected: f.expected } : {}),
          ...(f.actual ? { actual: f.actual } : {}),
          url: page && !page.isClosed() ? redactUrl(page.url()) : '',
          kind: f.kind,
          transient: f.transient,
        };
        // Self-healing hint: if the target is gone, look for similar elements and suggest (never apply) a locator.
        if ('target' in step && step.target && page && (f.kind === 'assertion' || f.kind === 'timeout') && /no matching|waiting for|Timeout/i.test(`${f.actual ?? ''} ${f.message}`)) {
          const suggestions = await suggestLocators(page, step.target).catch(() => []);
          if (suggestions.length) failure.suggestedLocators = suggestions;
        }
        if (config.evidence.screenshots !== 'off') await takeScreenshot('failure', `Page at failure: ${steps[i]!.summary}`, false, i);
        break;
      }
    }
    if (!failure && config.evidence.screenshots === 'always') await takeScreenshot('final', 'Page after the last step');
    // Performance readings for the page the test ended on (unless a step already measured it).
    if (!perf && page && !page.isClosed()) perf = await measurePerformance(page);
  } catch (err) {
    const f = classify(err);
    failure = { stepIndex: -1, action: 'navigate', stepSummary: 'browser setup', message: f.message, kind: 'browser', transient: true };
  } finally {
    if (context) {
      const keepTrace = traceMode === 'always' || (traceMode === 'on-failure' && failure);
      if (traceMode !== 'off') {
        const rel = toPosix(path.join('traces', `${fileBase}.zip`));
        try {
          if (keepTrace) {
            await context.tracing.stop({ path: path.join(dir, rel) });
            addEvidence({ type: 'trace', path: rel, contentType: 'application/zip', description: 'Playwright trace — open with "npx playwright show-trace <file>"' });
          } else await context.tracing.stop();
        } catch {
          /* context may already be closed (cancelled / crashed) */
        }
      }
      await context.close().catch(() => undefined);
    }
  }

  if (consoleEntries.length || network.length) {
    const rel = toPosix(path.join('logs', `${fileBase}-browser.json`));
    writeJsonAtomic(path.join(dir, rel), { testId: test.id, console: consoleEntries, network });
    addEvidence({ type: 'console', path: rel, contentType: 'application/json', description: `Browser console (${consoleEntries.length}) and failed requests (${network.length})` });
  }

  const stepFailed = failure && failure.stepIndex >= 0 ? steps[failure.stepIndex]!.status : null;
  const status: TestResult['status'] = !failure ? (steps.every((s) => s.status === 'passed') ? 'passed' : 'not-run') : stepFailed === 'failed' ? 'failed' : 'error';
  const reproduction = failure
    ? [
        `Start the application so that ${config.baseURL} is reachable.`,
        'Open a fresh browser profile (no cookies or stored data).',
        ...test.steps.slice(0, Math.max(failure.stepIndex + 1, 0)).map((s, i) => `${i + 1}. ${describeStep(s)}`),
        `Observe: expected ${failure.expected ?? 'the step to succeed'}, got ${failure.actual ?? failure.message}.`,
        `Re-run just this test: kiroproof verify --test ${test.id}`,
      ]
    : [];

  return {
    id: test.id,
    name: test.name,
    requirementId: p.requirementId,
    ...(test.description ? { description: test.description } : {}),
    ...(test.expected ? { expected: test.expected } : {}),
    status,
    flaky: false,
    startedAt,
    durationMs: Date.now() - t0,
    steps,
    attempts: [],
    ...(failure ? { failure } : {}),
    evidence,
    console: consoleEntries,
    network,
    ...(a11y ? { accessibility: a11y } : {}),
    ...(perf ? { performance: perf } : {}),
    ...(visual.length ? { visual } : {}),
    reproduction,
    scope: scopeFor(test, config.baseURL),
  };
}
