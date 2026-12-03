import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Bot, ExternalLink, FileWarning, Inbox } from 'lucide-react';
import { api } from '../lib/api';
import { useProject } from '../lib/project';
import { useAsync } from '../lib/useAsync';
import { duration, plural, relTime } from '../lib/format';
import { RunButton } from '../components/RunButton';
import { Card, EmptyState, ErrorNote, Mono, PageHeader, Stat, StatusBadge, StatusIcon } from '../components/ui';

export function Overview() {
  const { detail, projectId, runs, live, isRunning } = useProject();
  const latestId = detail?.hasConfig ? detail.latestRunId : null;
  const latest = useAsync(() => (projectId && latestId ? api.run(projectId, latestId) : Promise.resolve(null)), [projectId, latestId]);
  if (!detail?.hasConfig || !projectId) return null;
  const report = latest.data;
  const reqs = detail.requirements;
  const testsTotal = reqs.reduce((n, r) => n + r.tests.length, 0);
  const failing = report?.tests.filter((t) => t.status === 'failed' || t.status === 'error') ?? [];
  const ambiguous = reqs.filter((r) => r.ambiguities.length > 0);
  const historical = runs.filter((r) => !r.corrupted && r.status !== 'running');
  const passRate = historical.length ? Math.round((historical.filter((r) => r.status === 'passed').length / historical.length) * 100) : null;

  const activity = [
    ...runs.slice(0, 8).map((r) => ({ at: r.startedAt, key: r.runId, node: <><StatusIcon status={r.status} /> <span>Run <Link className="font-mono text-accent hover:underline" to={`/verification?run=${r.runId}`}>{r.runId}</Link> {r.status} via {r.trigger}{r.label ? ` — “${r.label}”` : ''}</span></> })),
    ...detail.repairs.slice(0, 8).map((r) => ({ at: r.recordedAt, key: r.id, node: <><Bot className="size-4 text-accent shrink-0" aria-hidden /> <span>Agent recorded a fix for <Mono>{r.testId}</Mono> — <StatusBadge size="sm" status={r.outcome} /></span></> })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);

  return (
    <div className="space-y-5 kp-in">
      <PageHeader
        title={detail.project.name}
        description={<>Verifying <Mono className="text-fg">{detail.config?.baseURL}</Mono> · {plural(reqs.length, 'requirement')} · {plural(testsTotal, 'test')}</>}
        actions={<>
          {report && <a className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-line bg-card2 text-[13.5px] hover:border-muted/60" href={api.fileUrl(projectId, report.runId, 'report.html')} target="_blank" rel="noreferrer"><ExternalLink className="size-3.5" aria-hidden />HTML report</a>}
          <RunButton />
        </>}
      />

      {!detail.valid && (
        <ErrorNote error={{ message: 'kiroproof.config.json is invalid — verification is disabled until it is fixed.', hint: detail.issues.map((i) => `${i.path}: ${i.message}`).join('\n') }} />
      )}

      {isRunning && live && (
        <Card title={<span className="flex items-center gap-2"><StatusBadge status="running" /> Current run <Mono className="text-muted">{live.runId}</Mono></span>} actions={<Link to="/verification" className="text-[13px] text-accent hover:underline">Watch live</Link>}>
          <div className="flex items-center gap-3">
            <div className="flex-1 h-2 rounded-full bg-bg2 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={live.total} aria-valuenow={live.completed} aria-label="Tests completed">
              <div className="h-full bg-accent transition-all" style={{ width: `${(live.completed / Math.max(1, live.total)) * 100}%` }} />
            </div>
            <span className="text-[13px] tabular-nums text-muted">{live.completed}/{live.total} tests</span>
          </div>
          {live.currentTestId && <p className="text-[12.5px] text-muted mt-2">Running <Mono className="text-fg">{live.currentTestId}</Mono></p>}
        </Card>
      )}

      <section aria-labelledby="latest-heading" className="rounded-xl border border-line bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 id="latest-heading" className="text-[12px] uppercase tracking-wider text-muted">Last completed run</h2>
            {report ? (
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <StatusBadge status={report.status} size="lg" label={report.status === 'passed' ? 'All tests passed' : report.status === 'failed' ? `${report.summary.failed + report.summary.error} failing` : undefined} />
                <span className="text-muted text-[13px]"><Mono>{report.runId}</Mono> · {relTime(report.startedAt)} · {duration(report.durationMs)} · via {report.trigger}</span>
              </div>
            ) : latest.loading && latestId ? (
              <p className="text-muted mt-2">Loading…</p>
            ) : (
              <p className="mt-2 text-[15px]">Never verified. <span className="text-muted">Start the app at <Mono>{detail.config?.baseURL}</Mono> and press “Run verification”.</span></p>
            )}
            {report?.runError && <p className="mt-2 text-[13px] text-bad">{report.runError.message}{report.runError.hint && <span className="block text-muted">{report.runError.hint}</span>}</p>}
          </div>
          {report && (
            <dl className="grid grid-cols-5 gap-4 text-center">
              {([['Passed', report.summary.passed, 'text-ok'], ['Failed', report.summary.failed, 'text-bad'], ['Error', report.summary.error, 'text-bad'], ['Skipped', report.summary.skipped, 'text-warn'], ['Not run', report.summary.notRun, 'text-muted']] as const).map(([k, v, c]) => (
                <div key={k}><dt className="text-[11.5px] text-muted">{k}</dt><dd className={`text-[20px] font-semibold tabular-nums ${v ? c : 'text-muted/60'}`}>{v}</dd></div>
              ))}
            </dl>
          )}
        </div>
      </section>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Requirements" value={reqs.length} hint="Defined in config plus imported sources" />
        <Stat label="Verified (last run)" value={report ? report.coverage.verified : '—'} tone="ok" hint="All of the requirement's tests executed and passed in the last run" />
        <Stat label="Failed (last run)" value={report ? report.coverage.failed : '—'} tone={report?.coverage.failed ? 'bad' : 'muted'} />
        <Stat label="Without tests" value={reqs.filter((r) => r.tests.length === 0).length} tone="warn" hint="Requirements that nothing verifies yet" />
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-5">
        <Card title="Needs attention" actions={failing.length > 0 && <Link to="/evidence" className="text-[12.5px] text-accent hover:underline">All evidence</Link>} padded={false}>
          {failing.length === 0 && ambiguous.length === 0 ? (
            <EmptyState icon={<Inbox className="size-6" aria-hidden />} title={report ? 'Nothing failing in the last run' : 'No results yet'}>
              {report ? 'Every executed test passed. Requirements without tests are still unverified.' : 'Run verification to see failures here.'}
            </EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {failing.map((t) => (
                <li key={t.id} className="px-4 py-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <StatusIcon status={t.status} />
                    <Mono className="text-fg">{t.id}</Mono>
                    <span className="font-medium">{t.name}</span>
                    <span className="text-[12px] text-muted">· {t.requirementId} {reqs.find((r) => r.id === t.requirementId)?.title}</span>
                  </div>
                  {t.failure && (
                    <div className="mt-1.5 ml-6 text-[12.5px] space-y-0.5">
                      <p className="text-muted">Step {t.failure.stepIndex + 1}: <Mono className="text-fg">{t.failure.stepSummary}</Mono></p>
                      {t.failure.expected && <p><span className="text-muted">Expected </span>{t.failure.expected}</p>}
                      {t.failure.actual && <p><span className="text-muted">Actual </span><span className="text-bad">{t.failure.actual}</span></p>}
                    </div>
                  )}
                  <Link to={`/evidence?run=${report!.runId}&test=${t.id}`} className="ml-6 mt-1.5 inline-flex items-center gap-1 text-[12.5px] text-accent hover:underline">Inspect evidence <ArrowRight className="size-3" aria-hidden /></Link>
                </li>
              ))}
              {ambiguous.map((r) => (
                <li key={r.id} className="px-4 py-3 flex items-start gap-2">
                  <AlertTriangle className="size-4 text-warn mt-0.5" aria-hidden />
                  <div className="text-[13px]">
                    <p><Mono>{r.id}</Mono> <span className="font-medium">{r.title}</span> is ambiguous</p>
                    <p className="text-muted text-[12.5px]">“{r.ambiguities.map((a) => a.term).join('”, “')}” — {r.ambiguities[0]?.reason}</p>
                    <Link to={`/requirements?req=${r.id}`} className="text-[12.5px] text-accent hover:underline">Review requirement</Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="space-y-5">
          <Card title="Recent runs" actions={<Link to="/history" className="text-[12.5px] text-accent hover:underline">History</Link>} padded={false}>
            {runs.length === 0 ? (
              <EmptyState icon={<FileWarning className="size-6" aria-hidden />} title="No runs yet" />
            ) : (
              <ul className="divide-y divide-line">
                {runs.slice(0, 5).map((r) => (
                  <li key={r.runId}>
                    <Link to={`/verification?run=${r.runId}`} className="flex items-center gap-2 px-4 py-2.5 hover:bg-card2 text-[13px]">
                      <StatusIcon status={r.status} />
                      <Mono className="truncate">{r.runId}</Mono>
                      <span className="ml-auto text-muted tabular-nums text-[12px]">{r.summary.passed}✓ {r.summary.failed + r.summary.error}✕ · {relTime(r.startedAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {passRate !== null && <p className="px-4 py-2.5 border-t border-line text-[12px] text-muted">Historical: {passRate}% of {plural(historical.length, 'completed run')} passed overall.</p>}
          </Card>
          <Card title="Recent activity" padded={false}>
            {activity.length === 0 ? (
              <EmptyState title="No activity yet">Runs from the dashboard, CLI and Kiro (MCP) appear here.</EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {activity.map((a) => (
                  <li key={a.key} className="px-4 py-2.5 text-[12.5px] flex items-center gap-2 flex-wrap">
                    {a.node}
                    <span className="ml-auto text-muted text-[11.5px]">{relTime(a.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
