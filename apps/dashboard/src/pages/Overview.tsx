import { Link } from 'react-router-dom';
import { Bot, ExternalLink } from 'lucide-react';
import { api } from '../lib/api';
import { useProject } from '../lib/project';
import { useAsync } from '../lib/useAsync';
import { duration, plural, relTime } from '../lib/format';
import { RunButton } from '../components/RunButton';
import { AttentionCard, RunDelta, VerdictHero } from '../components/Insights';
import { Card, EmptyState, ErrorNote, Mono, PageHeader, StatusBadge, StatusIcon } from '../components/ui';

export function Overview() {
  const { detail, projectId, runs, live, isRunning } = useProject();
  const latestId = detail?.hasConfig ? detail.latestRunId : null;
  const latest = useAsync(() => (projectId && latestId ? api.run(projectId, latestId) : Promise.resolve(null)), [projectId, latestId]);
  if (!detail?.hasConfig || !projectId) return null;
  const report = latest.data;
  const reqs = detail.requirements;
  const testsTotal = reqs.reduce((n, r) => n + r.tests.length, 0);
  const failing = report?.tests.filter((t) => t.status === 'failed' || t.status === 'error') ?? [];
  const historical = runs.filter((r) => !r.corrupted && r.status !== 'running');
  const passRate = historical.length ? Math.round((historical.filter((r) => r.status === 'passed').length / historical.length) * 100) : null;

  const activity = [
    ...runs.slice(0, 8).map((r) => ({ at: r.startedAt, key: r.runId, icon: <StatusIcon status={r.status} />, text: <>{r.label ? <>“{r.label}” </> : 'Run '}<span className="text-muted">{r.summary.passed}/{r.summary.total} passed · via {r.trigger} · </span><Link className="font-mono text-[11.5px] text-accent hover:underline" to={`/verification?run=${r.runId}`}>{r.runId.slice(-11)}</Link></> })),
    ...detail.repairs.slice(0, 8).map((r) => ({ at: r.recordedAt, key: r.id, icon: <Bot className="text-accent" aria-hidden />, text: <>Kiro fixed <Mono>{r.testId}</Mono> <StatusBadge size="sm" status={r.outcome} /></> })),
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

      <VerdictHero
        reqs={reqs}
        report={report ?? null}
        aside={
          <div className="space-y-3">
            <p className="kp-label">Latest run</p>
            {report ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={report.status} label={report.status === 'passed' ? 'All tests passed' : report.status === 'failed' ? `${report.summary.failed + report.summary.error} failing` : undefined} />
                  {report.selection.testIds && <span className="text-[12px] text-warn">partial run</span>}
                </div>
                <p className="text-[12.5px] text-muted">
                  <Link className="font-mono text-accent hover:underline" to={`/verification?run=${report.runId}`}>{report.runId}</Link><br />
                  {relTime(report.startedAt)} · {duration(report.durationMs)} · via {report.trigger}
                </p>
                {failing[0] && <p className="text-[12.5px]">First failure: <Link className="font-mono text-bad hover:underline" to={`/evidence?run=${report.runId}&test=${failing[0].id}`}>{failing[0].id}</Link> <span className="text-muted">{failing[0].name}</span></p>}
                {report.runError && <p className="text-[12.5px] text-bad">{report.runError.message}</p>}
                <RunDelta projectId={projectId} report={report} runs={runs} />
              </>
            ) : latest.loading && latestId ? <p className="text-muted text-[13px]">Loading…</p> : (
              <p className="text-[13px] text-muted">Start the app at <Mono className="text-fg">{detail.config?.baseURL}</Mono>, then press Run verification.</p>
            )}
          </div>
        }
      />

      <div className="grid lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-5 items-start">
        <div className="min-w-0">
          <AttentionCard reqs={reqs} report={report ?? null} />
        </div>
        <Card title="Activity" actions={<Link to="/history" className="text-[12.5px] text-accent hover:underline">History</Link>} padded={false}>
          {activity.length === 0 ? (
            <EmptyState title="No activity yet">Runs from the dashboard, the CLI and Kiro (MCP), and the fixes Kiro records, appear here.</EmptyState>
          ) : (
            <ol className="relative px-4 py-3 space-y-3 before:absolute before:left-[23px] before:top-4 before:bottom-4 before:border-l before:border-dashed before:border-line">
              {activity.map((a) => (
                <li key={a.key} className="relative flex items-start gap-2.5 text-[12.5px]">
                  <span className="relative z-10 bg-card rounded-full [&>svg]:size-4">{a.icon}</span>
                  <span className="flex-1 min-w-0 leading-snug">{a.text}</span>
                  <span className="shrink-0 text-muted text-[11.5px]">{relTime(a.at)}</span>
                </li>
              ))}
            </ol>
          )}
          {passRate !== null && <p className="px-4 py-2.5 border-t kp-stitch text-[12px] text-muted">{passRate}% of {plural(historical.length, 'completed run')} fully passed.</p>}
        </Card>
      </div>
    </div>
  );
}
