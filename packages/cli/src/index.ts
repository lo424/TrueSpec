#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  CONFIG_FILE,
  KIROPROOF_VERSION,
  KiroProofError,
  resolveInside,
  applyInit,
  assertRunId,
  compareRuns,
  hasConfig,
  kiroproofHome,
  latestReport,
  listRunIds,
  listRuns,
  loadProject,
  criteriaStatus,
  planInit,
  readReport,
  toKiroProofError,
  type RunReport,
} from '@kiroproof/core';
import { chromiumStatus, generateMutants, renderReportPdf, runMutationTesting, runVerification } from '@kiroproof/verification-engine';
import { renderJUnit, renderMarkdownSummary } from '@kiroproof/report-generator';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');

// ---------- terminal formatting
const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code: number) => (s: string) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const bold = c(1), dim = c(2), red = c(31), green = c(32), yellow = c(33), violet = c(35), cyan = c(36);
const out = (s = '') => process.stdout.write(s + '\n');
const err = (s = '') => process.stderr.write(s + '\n');
const statusText = (s: string) => {
  const up = s.toUpperCase();
  if (s === 'passed' || s === 'verified') return green(`✓ ${up}`);
  if (s === 'failed' || s === 'error') return red(`✕ ${up}`);
  if (s === 'skipped' || s === 'cancelled') return yellow(`– ${up}`);
  return dim(`○ ${up}`);
};
const ms = (n: number) => (n < 1000 ? `${n}ms` : `${(n / 1000).toFixed(1)}s`);

const EXIT = { ok: 0, failed: 1, usage: 2, runError: 3 } as const;

const HELP = `${bold('kiroproof')} ${dim(KIROPROOF_VERSION)} — Don't trust generated code. Verify it.

${bold('Usage')}
  kiroproof <command> [options]

${bold('Commands')}
  init                 Create a starter ${CONFIG_FILE} (shows the plan; writes only with --yes)
  verify               Run verification in Chromium and record evidence
  report               Show a run report (latest completed by default)
  requirements         List requirements, their tests and latest status
  compare [base] [head]  Compare two runs (default: previous vs latest)
  mutate --file <path>   Mutation testing: plant small bugs one at a time and report which ones no test catches
  compare [base] [head]  Compare two runs (default: previous vs latest)
  doctor               Check the local environment
  serve                Start the dashboard on http://127.0.0.1:4317
  mcp                  Start the MCP server on stdio (for Kiro)

${bold('Common options')}
  -p, --project <dir>  Project directory (default: current directory)
      --json           Machine-readable output
  -h, --help           Show help

${bold('verify')}   --test <id>  --requirement <REQ-id>  --tag <tag> (all repeatable)  --browser chromium|firefox|webkit  --label <text>  --headed  --update-baselines  --junit <file>
${bold('report')}   --run <runId>  --latest  --markdown  --pdf <file>
${bold('init')}     --name <name>  --base-url <url>  --yes
${bold('serve')}    --port <n>
${bold('mcp')}      --project <dir> (repeatable) — only these directories (and dashboard-approved ones) are accessible

${bold('Exit codes')}  0 passed · 1 tests failed · 2 usage/config error · 3 run error (app unreachable, browser missing, cancelled)
`;

function projectDir(v: unknown): string {
  return path.resolve(typeof v === 'string' && v ? v : process.cwd());
}

function printReport(r: RunReport, dir: string) {
  out(`${violet(bold('KIROPROOF VERIFICATION'))}`);
  out(`${dim('Project:')} ${r.project.name}   ${dim('Run:')} ${r.runId}${r.label ? `  ${dim('Label:')} ${r.label}` : ''}`);
  out(`${dim('Started:')} ${r.startedAt}   ${dim('Duration:')} ${ms(r.durationMs)}   ${dim('Base URL:')} ${r.project.baseURL}`);
  out();
  if (r.runError) {
    out(red(`${r.runError.code}: ${r.runError.message}`));
    if (r.runError.hint) out(yellow(`→ ${r.runError.hint}`));
    out();
  }
  for (const t of r.tests) {
    out(`  ${statusText(t.status).padEnd(useColor ? 22 : 12)} ${cyan(t.id.padEnd(10))} ${t.name} ${dim(`(${t.requirementId}, ${ms(t.durationMs)})`)}${t.flaky ? yellow(' flaky') : ''}`);
    if (t.failure) {
      out(`      ${dim('failed step:')} ${t.failure.stepIndex + 1}. ${t.failure.stepSummary}`);
      if (t.failure.expected) out(`      ${dim('expected:')}    ${t.failure.expected}`);
      if (t.failure.actual) out(`      ${dim('actual:')}      ${red(t.failure.actual)}`);
      const shot = [...t.evidence].reverse().find((e) => e.type === 'screenshot');
      if (shot) out(`      ${dim('screenshot:')}  ${path.join(path.relative(process.cwd(), dir) || '.', '.kiroproof', 'runs', r.runId, shot.path)}`);
    }
    if (t.skipReason && t.status === 'skipped') out(`      ${dim(t.skipReason)}`);
  }
  const s = r.summary;
  out();
  out(`  ${green(`${s.passed} passed`)}  ${s.failed ? red(`${s.failed} failed`) : dim('0 failed')}  ${s.error ? red(`${s.error} error`) : dim('0 error')}  ${s.skipped ? yellow(`${s.skipped} skipped`) : dim('0 skipped')}  ${dim(`${s.notRun} not run`)}`);
  out(`  ${dim('Coverage:')} ${r.coverage.withTests}/${r.coverage.requirementsTotal} requirements have tests · ${r.coverage.verified} verified · ${r.coverage.failed} failed · ${r.coverage.untested} untested`);
  out();
  out(`${bold('Overall result:')} ${statusText(r.status)}`);
  const failedReqs = r.requirements.filter((q) => q.status === 'failed');
  if (failedReqs.length) {
    out();
    out(bold('Failed requirements:'));
    for (const q of failedReqs) out(`  ${red(q.id)} — ${q.title}`);
  }
  out();
  out(`${dim('Report:')} ${path.join(path.relative(process.cwd(), dir) || '.', '.kiroproof', 'runs', r.runId, 'report.html')}`);
}

function exitFor(r: RunReport): number {
  if (r.status === 'passed') return EXIT.ok;
  if (r.status === 'failed') return EXIT.failed;
  return EXIT.runError;
}

function parseBrowser(v: string): 'chromium' | 'firefox' | 'webkit' {
  if (v === 'chromium' || v === 'firefox' || v === 'webkit') return v;
  throw new KiroProofError('INVALID_INPUT', `Unknown browser "${v}"`, 'Use chromium, firefox or webkit.');
}

async function cmdMutate(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { project: { type: 'string', short: 'p' }, file: { type: 'string', short: 'f' }, limit: { type: 'string' }, yes: { type: 'boolean', short: 'y' }, json: { type: 'boolean' } } });
  const dir = projectDir(values.project);
  if (!values.file) {
    err(red('Pass --file <path inside the project> to mutate, e.g. --file public/js/store.js'));
    return EXIT.usage;
  }
  const limit = values.limit ? Math.max(1, Math.min(100, Number(values.limit) || 15)) : 15;
  const preview = generateMutants(fs.readFileSync(resolveInside(dir, values.file), 'utf8'), limit);
  if (!values.yes) {
    out(`Mutation testing would temporarily edit ${values.file} ${preview.length} time(s), run the suite each time, and restore the original afterwards:`);
    for (const m of preview) out(dim(`  #${m.id} line ${m.line}: ${m.operator}   ${m.mutated}`));
    out(yellow('Nothing was changed. Re-run with --yes to start (a backup is kept in .kiroproof/mutation-backup while it runs).'));
    return EXIT.ok;
  }
  const controller = new AbortController();
  process.on('SIGINT', () => controller.abort());
  const r = await runMutationTesting({ projectDir: dir, file: values.file, limit, signal: controller.signal, onProgress: (m) => !values.json && out(m) });
  if (values.json) out(JSON.stringify(r, null, 2));
  else {
    out(`
Mutation score: ${Math.round(r.score * 100)}% — ${r.killed} killed, ${r.survived} survived (file restored)`);
    for (const m of r.mutants.filter((x) => x.outcome === 'survived')) out(yellow(`  survived #${m.id} line ${m.line}: ${m.operator}   ${m.mutated}`));
    if (r.survived) out(dim('Survivors are code changes no test noticed: add a test for each, or confirm the change is harmless.'));
  }
  return r.survived ? EXIT.failed : EXIT.ok;
}

async function cmdVerify(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { project: { type: 'string', short: 'p' }, test: { type: 'string', short: 't', multiple: true }, requirement: { type: 'string', short: 'r', multiple: true }, tag: { type: 'string', multiple: true }, browser: { type: 'string' }, 'update-baselines': { type: 'boolean' }, label: { type: 'string' }, json: { type: 'boolean' }, headed: { type: 'boolean' }, junit: { type: 'string' } } });
  const dir = projectDir(values.project);
  // --requirement and --tag select tests from the config; combined with --test they add up (union).
  let testIds = values.test ?? [];
  if (values.requirement?.length || values.tag?.length) {
    const p = loadProject(dir);
    const wantReq = new Set((values.requirement ?? []).flatMap((x) => x.split(',')).map((x) => x.trim().toUpperCase()).filter(Boolean));
    const wantTag = new Set((values.tag ?? []).flatMap((x) => x.split(',')).map((x) => x.trim().toLowerCase()).filter(Boolean));
    const unknown = [...wantReq].filter((id) => !p.requirements.some((r) => r.id.toUpperCase() === id));
    if (unknown.length) {
      err(red(`Unknown requirement(s): ${unknown.join(', ')}`));
      return EXIT.usage;
    }
    const picked = p.requirements.flatMap((r) => r.tests.filter((t) => wantReq.has(r.id.toUpperCase()) || (t.tags ?? []).some((g) => wantTag.has(g.toLowerCase()))).map((t) => t.id));
    testIds = [...new Set([...testIds, ...picked])];
    if (testIds.length === 0) {
      err(red('No tests match the given --requirement/--tag filters.'));
      return EXIT.usage;
    }
  }
  const controller = new AbortController();
  let interrupted = false;
  process.on('SIGINT', () => {
    if (interrupted) process.exit(EXIT.runError);
    interrupted = true;
    err(yellow('\nCancelling… (press Ctrl+C again to force quit)'));
    controller.abort();
  });
  if (!values.json) out(dim(`KiroProof ${KIROPROOF_VERSION} — verifying ${dir}`));
  const report = await runVerification({
    projectDir: dir,
    ...(testIds.length ? { testIds } : {}),
    ...(values.label ? { label: values.label } : {}),
    ...(values.headed ? { headless: false } : {}),
    ...(values.browser ? { browser: parseBrowser(values.browser) } : {}),
    ...(values['update-baselines'] ? { updateBaselines: true } : {}),
    trigger: 'cli',
    signal: controller.signal,
    onEvent: (e) => {
      if (values.json) return;
      if (e.type === 'run-started') out(dim(`Run ${e.runId}: ${e.total} test(s)\n`));
      if (e.type === 'test-finished') out(`${dim(`[${e.completed}/${e.total}]`)} ${statusText(e.test.status)} ${e.test.id} ${dim(e.test.name)}`);
    },
  });
  if (values.junit) {
    const file = path.resolve(values.junit);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, renderJUnit(report));
    if (!values.json) out(dim(`JUnit XML written to ${file}`));
  }
  if (values.json) out(JSON.stringify(report, null, 2));
  else {
    out();
    printReport(report, dir);
  }
  return exitFor(report);
}

async function cmdReport(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { project: { type: 'string', short: 'p' }, run: { type: 'string' }, latest: { type: 'boolean' }, json: { type: 'boolean' }, markdown: { type: 'boolean' }, pdf: { type: 'string' } } });
  const dir = projectDir(values.project);
  const r = values.run ? readReport(dir, assertRunId(values.run)) : latestReport(dir);
  if (r && values.pdf) {
    const file = await renderReportPdf(path.join(dir, '.kiroproof', 'runs', r.runId, 'report.html'), path.resolve(values.pdf));
    out(`PDF written: ${file}`);
    return EXIT.ok;
  }
  if (!r) throw new KiroProofError('RUN_NOT_FOUND', 'No completed runs yet', 'Run "kiroproof verify" first.');
  if (values.json) out(JSON.stringify(r, null, 2));
  else if (values.markdown) out(renderMarkdownSummary(r));
  else printReport(r, dir);
  return EXIT.ok;
}

function cmdRequirements(argv: string[]): number {
  const { values } = parseArgs({ args: argv, options: { project: { type: 'string', short: 'p' }, json: { type: 'boolean' } } });
  const dir = projectDir(values.project);
  const p = loadProject(dir);
  if (!p.valid) {
    err(red(`${CONFIG_FILE} is invalid:`));
    for (const i of p.issues) err(`  ${i.path}: ${i.message}`);
    return EXIT.usage;
  }
  const latest = latestReport(dir);
  const st = new Map(latest?.requirements.map((r) => [r.id, r.status]) ?? []);
  const testSt = new Map(latest?.tests.map((t) => [t.id, t.status]) ?? []);
  const crit = (r: (typeof p.requirements)[number]) => criteriaStatus(r.acceptanceCriteria, r.tests, (id) => testSt.get(id));
  if (values.json) {
    out(JSON.stringify({ latestRunId: latest?.runId ?? null, requirements: p.requirements.map((r) => ({ ...r, latestStatus: st.get(r.id) ?? (r.tests.length ? 'not-run' : 'untested'), criteria: crit(r) })), warnings: p.importWarnings }, null, 2));
    return EXIT.ok;
  }
  out(`${bold(p.name)} ${dim(`— ${p.requirements.length} requirements${latest ? `, status from ${latest.runId}` : ', never verified'}`)}`);
  out();
  for (const r of p.requirements) {
    const s = st.get(r.id) ?? (r.tests.length ? 'not-run' : 'untested');
    out(`  ${statusText(s).padEnd(useColor ? 24 : 14)} ${cyan(r.id.padEnd(9))} ${r.title} ${dim(`[${r.category}, ${r.priority}] tests: ${r.tests.map((t) => t.id).join(', ') || 'none'}`)}`);
    for (const a of r.ambiguities) out(`      ${yellow(`⚠ ambiguous "${a.term}":`)} ${a.reason} ${dim(a.suggestion)}`);
    const cs = crit(r);
    if (cs.length) {
      const proven = cs.filter((c) => c.status === 'verified').length;
      out(`      ${dim(`acceptance criteria: ${proven}/${cs.length} proven`)}`);
      for (const c of cs.filter((x) => x.status !== 'verified')) {
        out(`      ${c.status === 'untested' ? yellow(`○ criterion ${c.number} has no test:`) : c.status === 'failed' ? red(`✕ criterion ${c.number} failing:`) : dim(`○ criterion ${c.number} not run:`)} ${c.text}`);
      }
    }
  }
  for (const w of p.importWarnings) out(yellow(`  ⚠ ${w}`));
  return EXIT.ok;
}

function cmdHistory(argv: string[]): number {
  const { values } = parseArgs({ args: argv, options: { project: { type: 'string', short: 'p' }, json: { type: 'boolean' } } });
  const runs = listRuns(projectDir(values.project));
  if (values.json) {
    out(JSON.stringify(runs, null, 2));
    return EXIT.ok;
  }
  if (!runs.length) out(dim('No runs yet. Run "kiroproof verify".'));
  for (const r of runs) {
    out(`${cyan(r.runId)}  ${statusText(r.status).padEnd(useColor ? 22 : 12)} ${String(r.summary.passed).padStart(3)} passed ${String(r.summary.failed).padStart(3)} failed  ${dim(ms(r.durationMs).padStart(6))}  ${dim(r.trigger)}${r.label ? ` ${dim(`"${r.label}"`)}` : ''}${r.corrupted ? red(' (corrupted)') : ''}`);
  }
  return EXIT.ok;
}

function cmdCompare(argv: string[]): number {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { project: { type: 'string', short: 'p' }, json: { type: 'boolean' } } });
  const dir = projectDir(values.project);
  const ids = listRunIds(dir);
  const head = positionals[1] ?? ids[0];
  const base = positionals[0] ?? ids[1];
  if (!head || !base) throw new KiroProofError('RUN_NOT_FOUND', 'Need at least two runs to compare');
  const cmp = compareRuns(readReport(dir, assertRunId(base)), readReport(dir, assertRunId(head)));
  if (values.json) {
    out(JSON.stringify(cmp, null, 2));
    return EXIT.ok;
  }
  out(`${bold('Compare')} ${base} → ${head}`);
  for (const w of cmp.warnings) out(yellow(`  ⚠ ${w}`));
  const list = (title: string, items: typeof cmp.unchanged, color: (s: string) => string) => {
    out(`\n${bold(title)} ${dim(`(${items.length})`)}`);
    for (const i of items) out(`  ${color(i.testId)} ${i.name} ${dim(`${i.before ?? '—'} → ${i.after ?? '—'}`)}`);
  };
  list('Newly passing', cmp.newlyPassing, green);
  list('Newly failing', cmp.newlyFailing, red);
  if (cmp.otherChanges.length) list('Other status changes', cmp.otherChanges, yellow);
  if (cmp.added.length) list('Added tests', cmp.added, cyan);
  if (cmp.removed.length) list('Removed tests', cmp.removed, dim);
  out(`\n${dim(`${cmp.unchanged.length} test(s) unchanged`)}`);
  return EXIT.ok;
}

function cmdInit(argv: string[]): number {
  const { values } = parseArgs({ args: argv, options: { project: { type: 'string', short: 'p' }, name: { type: 'string' }, 'base-url': { type: 'string' }, yes: { type: 'boolean', short: 'y' } } });
  const dir = projectDir(values.project);
  const opts = { ...(values.name ? { name: values.name } : {}), ...(values['base-url'] ? { baseURL: values['base-url'] } : {}) };
  const plan = planInit(dir, opts);
  if (plan.files[0]!.exists) throw new KiroProofError('CONFIG_EXISTS', `${CONFIG_FILE} already exists in ${dir}`, 'KiroProof never overwrites it. Edit the file directly.');
  out(bold(`kiroproof init will create in ${dir}:`));
  for (const f of plan.files) out(`  ${f.exists ? dim('(exists, unchanged)') : green('+')} ${f.path} ${dim(`— ${f.description}`)}`);
  if (!values.yes) {
    out();
    out(yellow('Nothing was written. Re-run with --yes to create these files.'));
    return EXIT.ok;
  }
  applyInit(dir, opts);
  out(green('\nCreated. Next: edit baseURL and requirements, start your app, then run "kiroproof verify".'));
  return EXIT.ok;
}

async function cmdDoctor(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { project: { type: 'string', short: 'p' }, json: { type: 'boolean' } } });
  const dir = projectDir(values.project);
  const checks: { name: string; ok: boolean | null; detail: string; hint?: string }[] = [];
  const [maj, min] = process.versions.node.split('.').map(Number) as [number, number];
  checks.push({ name: 'Node.js', ok: maj > 20 || (maj === 20 && min >= 19), detail: process.version, hint: 'Install Node.js 20.19+ (22 LTS recommended).' });
  const ch = chromiumStatus();
  checks.push({ name: 'Playwright Chromium', ok: ch.installed, detail: ch.installed ? ch.path : 'not installed', hint: 'npx playwright install chromium' });
  const home = kiroproofHome();
  let writable = true;
  try {
    fs.mkdirSync(home, { recursive: true });
    fs.accessSync(home, fs.constants.W_OK);
  } catch {
    writable = false;
  }
  checks.push({ name: 'State directory', ok: writable, detail: home, hint: 'Set KIROPROOF_HOME to a writable directory.' });
  if (hasConfig(dir)) {
    const p = loadProject(dir);
    checks.push({ name: CONFIG_FILE, ok: p.valid, detail: p.valid ? `${p.requirements.length} requirements, ${p.requirements.reduce((n, r) => n + r.tests.length, 0)} tests` : p.issues.map((i) => `${i.path}: ${i.message}`).join('; '), hint: 'Fix the listed issues.' });
    if (p.config) {
      let reachable = false;
      try {
        await fetch(p.config.baseURL, { signal: AbortSignal.timeout(4000), redirect: 'manual' });
        reachable = true;
      } catch {
        /* unreachable */
      }
      checks.push({ name: 'Application reachable', ok: reachable, detail: p.config.baseURL, hint: 'Start your app, or fix baseURL.' });
    }
  } else {
    checks.push({ name: CONFIG_FILE, ok: null, detail: `not found in ${dir}`, hint: 'Run "kiroproof init".' });
  }
  const dash = path.join(repoRoot, 'apps', 'dashboard', 'dist', 'index.html');
  checks.push({ name: 'Dashboard build', ok: fs.existsSync(dash), detail: fs.existsSync(dash) ? 'built' : 'not built', hint: 'npm run build' });
  if (values.json) {
    out(JSON.stringify(checks, null, 2));
  } else {
    out(bold('kiroproof doctor'));
    for (const ck of checks) {
      const icon = ck.ok === true ? green('✓') : ck.ok === false ? red('✕') : yellow('–');
      out(`  ${icon} ${ck.name.padEnd(24)} ${dim(ck.detail)}`);
      if (ck.ok !== true && ck.hint) out(`      ${yellow('→')} ${ck.hint}`);
    }
  }
  return checks.some((ck) => ck.ok === false) ? EXIT.runError : EXIT.ok;
}

async function cmdServe(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { port: { type: 'string' }, host: { type: 'string' }, 'read-only': { type: 'boolean' } } });
  const host = values.host ?? '127.0.0.1';
  if (!['127.0.0.1', 'localhost', '::1'].includes(host)) {
    throw new KiroProofError('PERMISSION_DENIED', 'The dashboard only binds to loopback addresses', 'KiroProof can run browsers on your machine; it must not be exposed to the network.');
  }
  const port = Number(values.port ?? process.env.KIROPROOF_PORT ?? 4317);
  const { createServer } = await import('@kiroproof/server');
  const app = await createServer({
    dashboardDir: path.join(repoRoot, 'apps', 'dashboard', 'dist'),
    cliEntry: fileURLToPath(import.meta.url),
    exampleProjectPath: path.join(repoRoot, 'examples', 'student-dashboard'),
    ...(values['read-only'] ? { readOnly: true } : {}),
  });
  await app.listen({ host, port });
  const dashBuilt = fs.existsSync(path.join(repoRoot, 'apps', 'dashboard', 'dist', 'index.html'));
  out(`${violet(bold('KiroProof'))} dashboard → ${bold(`http://localhost:${port}`)} ${dim('(local only)')}`);
  if (!dashBuilt) out(yellow('Dashboard is not built yet; run "npm run build". The API is available at /api.'));
  const stop = async () => {
    out(dim('\nShutting down…'));
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  return new Promise<number>(() => undefined);
}

async function cmdMcp(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { project: { type: 'string', short: 'p', multiple: true }, 'no-registry': { type: 'boolean' } } });
  const projects = (values.project ?? []).map((p) => path.resolve(p));
  for (const p of projects) if (!fs.existsSync(p)) throw new KiroProofError('PROJECT_NOT_FOUND', `--project directory not found: ${p}`);
  const { startStdioServer } = await import('@kiroproof/mcp-server');
  await startStdioServer({ projects, includeRegistry: !values['no-registry'] });
  return new Promise<number>(() => undefined);
}

export async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === '-h' || cmd === '--help' || cmd === 'help') {
    out(HELP);
    return EXIT.ok;
  }
  if (cmd === '-v' || cmd === '--version') {
    out(KIROPROOF_VERSION);
    return EXIT.ok;
  }
  if (rest.includes('-h') || rest.includes('--help')) {
    out(HELP);
    return EXIT.ok;
  }
  const commands: Record<string, (a: string[]) => number | Promise<number>> = {
    verify: cmdVerify,
    report: cmdReport,
    requirements: cmdRequirements,
    history: cmdHistory,
    compare: cmdCompare,
    init: cmdInit,
    doctor: cmdDoctor,
    serve: cmdServe,
    mcp: cmdMcp,
    mutate: cmdMutate,
  };
  const fn = commands[cmd];
  if (!fn) {
    err(red(`Unknown command "${cmd}".`) + ' Run "kiroproof --help".');
    return EXIT.usage;
  }
  try {
    return await fn(rest);
  } catch (e) {
    const ke = toKiroProofError(e);
    const isArgError = (e as { code?: string })?.code?.startsWith?.('ERR_PARSE_ARGS');
    if (isArgError) {
      err(red((e as Error).message));
      err(dim('Run "kiroproof --help" for usage.'));
      return EXIT.usage;
    }
    err(red(`${ke.code}: ${ke.message}`));
    if (ke.hint) err(yellow(`→ ${ke.hint}`));
    const usageCodes = ['CONFIG_NOT_FOUND', 'CONFIG_INVALID', 'CONFIG_EXISTS', 'INVALID_INPUT', 'TEST_NOT_FOUND', 'NO_TESTS', 'PROJECT_NOT_FOUND', 'RUN_NOT_FOUND', 'PATH_OUTSIDE_PROJECT'];
    return usageCodes.includes(ke.code) ? EXIT.usage : EXIT.runError;
  }
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      err(red(String((e as Error)?.message ?? e)));
      process.exitCode = EXIT.runError;
    },
  );
}
