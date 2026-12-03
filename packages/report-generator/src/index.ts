import type { RunReport, TestResult, TestStatus, RequirementRunStatus } from '@kiroproof/core';

export interface RenderOptions {
  /** Returns file bytes for an evidence path (relative to the run dir) or null if unavailable. */
  readEvidence?: (relPath: string) => Buffer | null;
  /** Images larger than this are linked instead of embedded. */
  maxEmbedBytes?: number;
}

const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const STATUS_LABEL: Record<string, string> = {
  passed: 'Passed',
  failed: 'Failed',
  error: 'Error',
  skipped: 'Skipped',
  'not-run': 'Not run',
  cancelled: 'Cancelled',
  running: 'Running',
  verified: 'Verified',
  untested: 'No tests',
};
const STATUS_ICON: Record<string, string> = {
  passed: '✓', verified: '✓', failed: '✕', error: '!', skipped: '–', 'not-run': '○', cancelled: '■', untested: '○', running: '…',
};
const tone = (s: string) =>
  s === 'passed' || s === 'verified' ? 'ok' : s === 'failed' || s === 'error' ? 'bad' : s === 'skipped' || s === 'cancelled' ? 'warn' : 'muted';

const badge = (s: TestStatus | RequirementRunStatus | string) =>
  `<span class="badge ${tone(s)}"><span aria-hidden="true">${STATUS_ICON[s] ?? '•'}</span> ${esc(STATUS_LABEL[s] ?? s)}</span>`;

const ms = (n: number) => (n < 1000 ? `${n} ms` : `${(n / 1000).toFixed(n < 10_000 ? 2 : 1)} s`);

function evidenceBlock(t: TestResult, opts: RenderOptions): string {
  const max = opts.maxEmbedBytes ?? 1_500_000;
  const items = t.evidence.map((e) => {
    if (e.type === 'screenshot') {
      const buf = opts.readEvidence?.(e.path) ?? null;
      const img = buf && buf.length <= max ? `<img loading="lazy" alt="${esc(e.description)}" src="data:image/png;base64,${buf.toString('base64')}">` : `<p class="muted">Screenshot not embedded (${buf ? 'too large' : 'file unavailable'}): <code>${esc(e.path)}</code></p>`;
      return `<figure>${img}<figcaption>${esc(e.description)} · <code>${esc(e.path)}</code> · ${esc(e.createdAt)}</figcaption></figure>`;
    }
    return `<li><span class="tag">${esc(e.type)}</span> ${esc(e.description)} — <code>${esc(e.path)}</code></li>`;
  });
  const figs = items.filter((i) => i.startsWith('<figure'));
  const rest = items.filter((i) => !i.startsWith('<figure'));
  return `${figs.length ? `<div class="shots">${figs.join('')}</div>` : ''}${rest.length ? `<ul class="ev">${rest.join('')}</ul>` : ''}`;
}

function testBlock(t: TestResult, opts: RenderOptions): string {
  const open = t.status === 'failed' || t.status === 'error' ? ' open' : '';
  const f = t.failure;
  return `<details class="test"${open} id="${esc(t.id)}">
<summary>${badge(t.status)} <code>${esc(t.id)}</code> ${esc(t.name)} <span class="muted right">${esc(t.requirementId)} · ${ms(t.durationMs)}${t.flaky ? ' · flaky' : ''}</span></summary>
<div class="body">
${t.expected ? `<p><strong>Expected:</strong> ${esc(t.expected)}</p>` : ''}
${t.skipReason ? `<p class="warn-text"><strong>Skipped:</strong> ${esc(t.skipReason)}</p>` : ''}
${f ? `<div class="failure"><p><strong>Failed at step ${f.stepIndex + 1}:</strong> <code>${esc(f.stepSummary)}</code></p><p>${esc(f.message)}</p>
<table class="ea"><tr><th>Expected</th><td>${esc(f.expected ?? '—')}</td></tr><tr><th>Actual</th><td>${esc(f.actual ?? '—')}</td></tr><tr><th>Page URL</th><td><code>${esc(f.url ?? '—')}</code></td></tr></table></div>` : ''}
<ol class="steps">${t.steps
    .map((s) => `<li class="${tone(s.status)}">${badge(s.status)} <code>${esc(s.summary)}</code> <span class="muted">${ms(s.durationMs)}</span>${s.error ? `<div class="err">${esc(s.error)}</div>` : ''}</li>`)
    .join('')}</ol>
${t.attempts.length > 1 ? `<p><strong>Attempts:</strong> ${t.attempts.map((a) => `#${a.attempt} ${esc(a.status)}${a.failure ? ` (${esc(a.failure.message.slice(0, 80))})` : ''}`).join(' → ')}</p>` : ''}
${t.console.length ? `<p><strong>Browser console (${t.console.length}):</strong></p><pre>${esc(t.console.map((c) => `[${c.type}] ${c.text}`).join('\n'))}</pre>` : ''}
${t.network.length ? `<p><strong>Failed network requests:</strong></p><pre>${esc(t.network.map((n) => `${n.method} ${n.url} ${n.status ?? n.failure ?? ''}`).join('\n'))}</pre>` : ''}
${t.accessibility ? `<p><strong>Accessibility (axe-core):</strong> ${t.accessibility.violations.length} violation(s)</p>${t.accessibility.violations.length ? `<ul>${t.accessibility.violations.map((v) => `<li>${esc(v.impact)} — ${esc(v.help)} (${v.nodes} node${v.nodes === 1 ? '' : 's'})</li>`).join('')}</ul>` : ''}` : ''}
${t.reproduction.length ? `<p><strong>Reproduce:</strong></p><ol class="repro">${t.reproduction.map((r) => `<li>${esc(r)}</li>`).join('')}</ol>` : ''}
${evidenceBlock(t, opts)}
<p class="scope"><strong>Scope:</strong> ${esc(t.scope)}</p>
</div></details>`;
}

/** Renders a self-contained HTML report (inline CSS, embedded screenshots, no external requests). */
export function renderHtmlReport(report: RunReport, opts: RenderOptions = {}): string {
  const s = report.summary;
  const c = report.coverage;
  const failing = report.tests.filter((t) => t.status === 'failed' || t.status === 'error');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>KiroProof ${esc(report.runId)} — ${esc(report.project.name)}</title>
<style>
:root{--bg:#0B0D12;--bg2:#11151D;--card:#151A24;--border:#252C39;--accent:#8B7CFF;--ok:#32C98A;--bad:#F06A75;--warn:#EAB66A;--text:#F4F5FA;--muted:#929BAD}
@media (prefers-color-scheme: light){:root{--bg:#F7F8FB;--bg2:#EEF0F5;--card:#FFFFFF;--border:#DCE0E8;--accent:#5B4BDB;--ok:#16895A;--bad:#C93745;--warn:#9A6A12;--text:#12151C;--muted:#5B6474}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.55 Inter,system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:1080px;margin:0 auto;padding:32px 20px 64px}code,pre{font-family:"JetBrains Mono",ui-monospace,Consolas,monospace;font-size:12.5px}
pre{background:var(--bg2);border:1px solid var(--border);border-radius:8px;padding:10px;overflow:auto;white-space:pre-wrap}
h1{font-size:22px;margin:0 0 4px;letter-spacing:-.01em}h2{font-size:15px;margin:32px 0 12px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em}
.muted{color:var(--muted)}.right{float:right}.criteria{margin:6px 0 0;padding-left:18px;font-size:12.5px}.criteria li{margin:3px 0}.criteria .badge{font-size:10.5px;padding:0 6px}.brand{color:var(--accent);font-weight:600;letter-spacing:.04em;font-size:12px;text-transform:uppercase}
.hero{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;align-items:flex-start;border-bottom:1px solid var(--border);padding-bottom:20px}
.big{font-size:18px;padding:6px 12px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px}
.stat{background:var(--card);border:1px solid var(--border);border-radius:10px;padding:12px}.stat b{display:block;font-size:22px}
.badge{display:inline-flex;gap:4px;align-items:center;border-radius:999px;padding:1px 9px;font-size:12px;font-weight:600;border:1px solid currentColor}
.ok{color:var(--ok)}.bad{color:var(--bad)}.warn{color:var(--warn)}.muted.badge{color:var(--muted)}.warn-text{color:var(--warn)}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--border);border-radius:10px;overflow:hidden}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--border);vertical-align:top}th{color:var(--muted);font-weight:500;font-size:12px}
.test{background:var(--card);border:1px solid var(--border);border-radius:10px;margin:8px 0}.test summary{cursor:pointer;padding:10px 12px;list-style:none}
.test summary::-webkit-details-marker{display:none}.test .body{padding:0 14px 14px;border-top:1px solid var(--border)}
.failure{border-left:3px solid var(--bad);background:color-mix(in srgb,var(--bad) 8%,transparent);padding:8px 12px;border-radius:6px;margin:12px 0}
.ea{margin-top:8px}.ea th{width:110px}.steps{padding-left:20px}.steps li{margin:4px 0}.steps li .badge{font-size:11px}
.err{color:var(--bad);font-family:ui-monospace,monospace;font-size:12px;margin:2px 0 0}
.shots{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px;margin:12px 0}
figure{margin:0;background:var(--bg2);border:1px solid var(--border);border-radius:8px;overflow:hidden}figure img{width:100%;display:block}
figcaption{font-size:12px;color:var(--muted);padding:6px 8px}.tag{font-size:11px;border:1px solid var(--border);border-radius:4px;padding:0 5px;color:var(--muted)}
.scope{font-size:12.5px;color:var(--muted);border-top:1px dashed var(--border);padding-top:8px}.notice{border:1px solid var(--warn);color:var(--warn);border-radius:8px;padding:10px 12px}
a{color:var(--accent)}
</style></head><body><main>
<div class="hero"><div><div class="brand">KiroProof verification report</div><h1>${esc(report.project.name)}</h1>
<div class="muted"><code>${esc(report.runId)}</code>${report.label ? ` · ${esc(report.label)}` : ''} · ${esc(report.startedAt)} · ${ms(report.durationMs)} · via ${esc(report.trigger)}</div>
<div class="muted">Base URL <code>${esc(report.project.baseURL)}</code></div></div>
<div>${badge(report.status).replace('class="badge', 'class="badge big')}</div></div>
${report.runError ? `<p class="notice"><strong>${esc(report.runError.code)}:</strong> ${esc(report.runError.message)}${report.runError.hint ? `<br>${esc(report.runError.hint)}` : ''}</p>` : ''}
<h2>Summary</h2>
<div class="grid">
<div class="stat"><b>${s.total}</b><span class="muted">tests</span></div>
<div class="stat ok"><b>${s.passed}</b>passed</div><div class="stat bad"><b>${s.failed}</b>failed</div>
<div class="stat ${s.error ? 'bad' : 'muted'}"><b>${s.error}</b>errors</div><div class="stat warn"><b>${s.skipped}</b>skipped</div>
<div class="stat muted"><b>${s.notRun}</b>not run</div></div>
<p class="muted">Requirement coverage: ${c.withTests}/${c.requirementsTotal} requirements have tests · ${c.executed} executed · ${c.verified} verified · ${c.failed} failed. Coverage shows which requirements were exercised; it is not proof the whole application is correct.</p>
${failing.length ? `<h2>Failures</h2><ul>${failing.map((t) => `<li><a href="#${esc(t.id)}"><code>${esc(t.id)}</code></a> ${esc(t.name)} — ${esc(t.failure?.message ?? t.status)}</li>`).join('')}</ul>` : ''}
<h2>Requirements</h2>
<table><thead><tr><th>ID</th><th>Requirement</th><th>Category</th><th>Priority</th><th>Status</th><th>Tests</th></tr></thead><tbody>
${report.requirements.map((r) => `<tr><td><code>${esc(r.id)}</code></td><td>${esc(r.title)}${r.source ? `<div class="muted">${esc(r.source)}</div>` : ''}${r.criteria?.length ? `<ol class="criteria">${r.criteria.map((c) => `<li>${badge(c.status)} ${esc(c.text)}${c.testIds.length ? ` <span class="muted">(${c.testIds.map(esc).join(', ')})</span>` : ''}</li>`).join('')}</ol>` : ''}</td><td>${esc(r.category)}</td><td>${esc(r.priority)}</td><td>${badge(r.status)}</td><td>${r.testIds.map((id) => `<a href="#${esc(id)}"><code>${esc(id)}</code></a>`).join(' ') || '<span class="muted">—</span>'}</td></tr>`).join('')}
</tbody></table>
<h2>Tests</h2>
${report.tests.map((t) => testBlock(t, opts)).join('\n')}
<h2>Environment</h2>
<table><tr><th>KiroProof</th><td>${esc(report.environment.kiroproofVersion)}</td></tr><tr><th>Browser</th><td>${esc(report.environment.browser)} ${esc(report.environment.browserVersion ?? '')} ${report.environment.headless ? '(headless)' : ''}</td></tr>
<tr><th>Node.js</th><td>${esc(report.environment.node)}</td></tr><tr><th>Platform</th><td>${esc(report.environment.platform)}</td></tr><tr><th>Config hash</th><td><code>${esc(report.configHash)}</code></td></tr>
${report.previousRunId ? `<tr><th>Previous run</th><td><code>${esc(report.previousRunId)}</code></td></tr>` : ''}</table>
<p class="muted" style="margin-top:24px">Generated by KiroProof. Results come from executed browser checks; screenshots show the page at the moment of capture only.</p>
</main></body></html>`;
}

// ---------------------------------------------------------------------------
// JUnit XML, for CI systems (GitHub Actions, GitLab, Jenkins) that display test results.

const xml = (s: unknown): string =>
  String(s ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** One <testsuite> per run; each test is a <testcase> whose classname is its requirement. Skipped and not-run are never reported as passed. */
export function renderJUnit(report: RunReport): string {
  // Counted from the tests themselves so the XML can never disagree with its own <testcase> elements.
  const count = (...st: string[]) => report.tests.filter((t) => st.includes(t.status)).length;
  const s = { total: report.tests.length, failed: count('failed'), error: count('error'), skipped: count('skipped'), notRun: count('not-run') };
  const secs = (ms: number) => (ms / 1000).toFixed(3);
  const total = report.tests.reduce((n, t) => n + t.durationMs, 0);
  const cases = report.tests.map((t) => {
    const head = `    <testcase classname="${xml(t.requirementId)}" name="${xml(`${t.id}: ${t.name}`)}" time="${secs(t.durationMs)}"`;
    const f = t.failure;
    const detail = f
      ? [`Step ${f.stepIndex + 1}: ${f.stepSummary}`, f.message, f.expected !== undefined ? `Expected: ${f.expected}` : '', f.actual !== undefined ? `Actual: ${f.actual}` : '', f.url ? `URL: ${f.url}` : '', '', 'Reproduce:', ...t.reproduction.map((r, i) => `  ${i + 1}. ${r}`)].filter((x, i, a) => x !== '' || a[i - 1] !== '').join('\n')
      : '';
    if (t.status === 'passed') return `${head}/>`;
    if (t.status === 'failed') return `${head}>\n      <failure message="${xml(f?.message ?? 'failed')}" type="${xml(f?.kind ?? 'assertion')}">${xml(detail)}</failure>\n    </testcase>`;
    if (t.status === 'error') return `${head}>\n      <error message="${xml(f?.message ?? 'error')}" type="${xml(f?.kind ?? 'internal')}">${xml(detail)}</error>\n    </testcase>`;
    return `${head}>\n      <skipped message="${xml(t.status === 'skipped' ? (t.skipReason ?? 'skipped') : 'not run')}"/>\n    </testcase>`;
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="KiroProof" tests="${s.total}" failures="${s.failed}" errors="${s.error}" skipped="${s.skipped + s.notRun}" time="${secs(total)}">`,
    `  <testsuite name="${xml(report.project.name)}" id="${xml(report.runId)}" tests="${s.total}" failures="${s.failed}" errors="${s.error}" skipped="${s.skipped + s.notRun}" time="${secs(total)}" timestamp="${xml(report.startedAt)}">`,
    ...(report.runError ? [`    <system-err>${xml(`${report.runError.code}: ${report.runError.message}`)}</system-err>`] : []),
    ...cases,
    '  </testsuite>',
    '</testsuites>',
    '',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Markdown summary, e.g. for $GITHUB_STEP_SUMMARY or a pull-request comment.

const md = (s: unknown): string =>
  String(s ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[\\`*_[\]|<>#]/g, (c) => '\\' + c)
    .slice(0, 300);

const MD_STATUS: Record<string, string> = {
  passed: '✅ passed', verified: '✅ verified', failed: '❌ failed', error: '⚠️ error', skipped: '⏭️ skipped', 'not-run': '○ not run', untested: '○ no tests', cancelled: '■ cancelled',
};

export function renderMarkdownSummary(report: RunReport): string {
  const s = report.summary;
  const c = report.coverage;
  const lines = [
    `## KiroProof · ${MD_STATUS[report.status] ?? report.status}`,
    '',
    `**${md(report.project.name)}** · run \`${report.runId}\` · ${s.passed}/${s.total} passed · ${s.failed} failed · ${s.error} error · ${s.skipped} skipped · ${s.notRun} not run`,
    '',
  ];
  if (report.runError) lines.push(`> **${md(report.runError.code)}:** ${md(report.runError.message)}`, '');
  const failing = report.tests.filter((t) => t.status === 'failed' || t.status === 'error');
  if (failing.length) {
    lines.push('### Failures', '', '| Test | Requirement | Failed step | Expected | Actual |', '|---|---|---|---|---|');
    for (const t of failing) {
      const f = t.failure;
      lines.push(`| \`${t.id}\` ${md(t.name)} | ${md(t.requirementId)} | ${f ? `${f.stepIndex + 1}. ${md(f.stepSummary)}` : '—'} | ${md(f?.expected ?? '—')} | ${md(f?.actual ?? f?.message ?? '—')} |`);
    }
    lines.push('');
  }
  lines.push('### Requirements', '', '| Requirement | Status | Acceptance criteria proven |', '|---|---|---|');
  for (const r of report.requirements) {
    const cr = r.criteria ?? [];
    lines.push(`| \`${r.id}\` ${md(r.title)} | ${MD_STATUS[r.status] ?? r.status} | ${cr.length ? `${cr.filter((x) => x.status === 'verified').length}/${cr.length}` : '—'} |`);
  }
  lines.push('', `Coverage: ${c.withTests}/${c.requirementsTotal} requirements have tests · ${c.verified} verified · ${c.failed} failed. Results come from executed browser checks; coverage is not proof the whole application is correct.`, '');
  return lines.join('\n');
}
