import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ExternalLink, PlayCircle, Terminal } from 'lucide-react';
import { api, type RunReport, type TestResult } from '../lib/api';
import { useProject, type LiveRun } from '../lib/project';
import { useAsync } from '../lib/useAsync';
import { dateTime, duration } from '../lib/format';
import { RunButton } from '../components/RunButton';
import { TestDetail } from '../components/TestDetail';
import { RunDelta } from '../components/Insights';
import { Card, cx, EmptyState, ErrorNote, Mono, PageHeader, Spinner, StatusBadge, StatusIcon, Tabs } from '../components/ui';

type Filter = 'all' | 'failed' | 'passed' | 'skipped' | 'not-run';

interface Row { id: string; name: string; requirementId: string; status: string; durationMs?: number; failedStep?: string; result?: TestResult }

function rowsFromLive(live: LiveRun): Row[] {
  return live.order.map((t) => {
    const res = live.results[t.id];
    const st = live.state[t.id] ?? 'pending';
    return { id: t.id, name: t.name, requirementId: t.requirementId, status: st === 'pending' ? 'not-run' : st, ...(res ? { durationMs: res.durationMs, result: res, ...(res.failure ? { failedStep: res.failure.stepSummary } : {}) } : {}) };
  });
}

function rowsFromReport(r: RunReport): Row[] {
  return r.tests.map((t) => ({ id: t.id, name: t.name, requirementId: t.requirementId, status: t.status, durationMs: t.durationMs, result: t, ...(t.failure ? { failedStep: t.failure.stepSummary } : {}) }));
}

export function Verification() {
  const { projectId, detail, runs, live, isRunning } = useProject();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<Filter>('all');
  const [showLog, setShowLog] = useState(false);
  const requested = params.get('run');
  const latestId = detail?.hasConfig ? detail.latestRunId : null;
  // Which run to show: explicit ?run=, else the live run, else the latest completed run.
  // Which run to show: the live run while it executes (unless another run was picked), else ?run=, else the latest completed run.
  const viewingLive = isRunning && !!live && (!requested || requested === live.runId);
  const reportId = viewingLive ? null : requested ?? latestId;
  const report = useAsync(() => (projectId && reportId ? api.run(projectId, reportId) : Promise.resolve(null)), [projectId, reportId]);
  const firstFailing = report.data?.tests.find((t) => t.status === 'failed' || t.status === 'error')?.id ?? null;
  const selectedTest = params.get('test') ?? (viewingLive ? live?.currentTestId ?? null : firstFailing ?? report.data?.tests[0]?.id ?? null);

  const rows: Row[] = useMemo(() => {
    if (viewingLive && isRunning && live) return rowsFromLive(live);
    return report.data ? rowsFromReport(report.data) : [];
  }, [viewingLive, isRunning, live, report.data]);

  const filtered = rows.filter((r) => filter === 'all' || (filter === 'failed' ? r.status === 'failed' || r.status === 'error' : r.status === filter));
  const counts = { failed: rows.filter((r) => r.status === 'failed' || r.status === 'error').length, passed: rows.filter((r) => r.status === 'passed').length, skipped: rows.filter((r) => r.status === 'skipped').length, notRun: rows.filter((r) => r.status === 'not-run').length };
  const current = rows.find((r) => r.id === selectedTest) ?? null;
  const shownRunId = viewingLive && isRunning ? live!.runId : report.data?.runId ?? null;

  useEffect(() => {
    if (isRunning) setShowLog(true);
  }, [isRunning]);

  if (!detail?.hasConfig || !projectId) return null;

  return (
    <div className="space-y-4 kp-in">
      <PageHeader
        title="Verification"
        description="Every result below comes from executing the configured steps in Chromium."
        actions={<>
          {runs.length > 0 && (
            <select aria-label="Select run" className="h-9 rounded-lg border border-line bg-card2 px-2 text-[13px] font-mono" value={shownRunId ?? ''} onChange={(e) => setParams({ run: e.target.value })}>
              {live && isRunning && <option value={live.runId}>{live.runId} (running)</option>}
              {runs.map((r) => <option key={r.runId} value={r.runId}>{r.runId} — {r.status}</option>)}
            </select>
          )}
          <RunButton navigateTo={null} />
        </>}
      />

      {viewingLive && live && isRunning ? (
        <Card>
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge status="running" />
            <Mono className="text-muted">{live.runId}</Mono>
            <span className="text-[13px] text-muted">started {dateTime(live.startedAt)}</span>
            <span className="ml-auto text-[13px] tabular-nums">{live.completed} of {live.total} tests finished{live.currentTestId ? <> · running <Mono>{live.currentTestId}</Mono></> : ''}</span>
          </div>
          <div className="mt-3 h-2 rounded-full bg-bg2 overflow-hidden" role="progressbar" aria-label="Run progress" aria-valuemin={0} aria-valuemax={live.total} aria-valuenow={live.completed}>
            <div className="h-full bg-accent transition-all duration-300" style={{ width: `${(live.completed / Math.max(1, live.total)) * 100}%` }} />
          </div>
          <p className="text-[11.5px] text-muted mt-1.5">Progress counts finished tests reported by the engine — not an estimate.</p>
        </Card>
      ) : report.data ? (
        <Card>
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge status={report.data.status} />
            <Mono className="text-muted">{report.data.runId}</Mono>
            {report.data.label && <span className="text-[13px]">“{report.data.label}”</span>}
            <span className="text-[13px] text-muted">{dateTime(report.data.startedAt)} · {duration(report.data.durationMs)} · via {report.data.trigger}</span>
            <span className="ml-auto flex items-center gap-3">
              <a className="inline-flex items-center gap-1 text-[13px] text-accent hover:underline" href={api.fileUrl(projectId, report.data.runId, 'report.html')} target="_blank" rel="noreferrer"><ExternalLink className="size-3.5" aria-hidden />HTML report</a>
              <a className="inline-flex items-center gap-1 text-[13px] text-accent hover:underline" href={`/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(report.data.runId)}/report.pdf`}><ExternalLink className="size-3.5" aria-hidden />PDF</a>
            </span>
          </div>
          <dl className="mt-3 grid grid-cols-3 sm:grid-cols-6 gap-2">
            {([
              ['Total', report.data.summary.total, 'text-fg'],
              ['Passed', report.data.summary.passed, 'text-ok'],
              ['Failed', report.data.summary.failed, 'text-bad'],
              ['Errored', report.data.summary.error, 'text-bad'],
              ['Skipped', report.data.summary.skipped, 'text-warn'],
              ['Not run', report.data.summary.notRun, 'text-muted'],
            ] as const).map(([k, v, c]) => (
              <div key={k} className="rounded-lg bg-bg2 px-3 py-1.5"><dt className="text-[11px] text-muted">{k}</dt><dd className={cx('text-[18px] font-semibold tabular-nums', v ? c : 'text-muted/60')}>{v}</dd></div>
            ))}
          </dl>
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <RunDelta projectId={projectId} report={report.data} runs={runs} />
            <span className="text-[12px] text-muted">{report.data.coverage.verified} of {report.data.requirements.length} requirements had every linked test pass in this run · started {dateTime(report.data.startedAt)}{report.data.finishedAt ? ` · finished ${dateTime(report.data.finishedAt)}` : ''}</span>
          </div>
          <RunRecord report={report.data} integrity={runs.find((x) => x.runId === report.data!.runId)?.integrity} />
          {report.data.runError && <div className="mt-3"><ErrorNote error={{ message: `${report.data.runError.code}: ${report.data.runError.message}`, ...(report.data.runError.hint ? { hint: report.data.runError.hint } : {}) }} /></div>}
          {report.data.selection.testIds && <p className="text-[12px] text-muted mt-2">Partial run: only {report.data.selection.testIds.join(', ')} were selected.</p>}
        </Card>
      ) : null}

      {report.error && <ErrorNote error={report.error} onRetry={report.reload} />}

      {rows.length === 0 && !report.loading ? (
        <Card>
          <EmptyState icon={<PlayCircle className="size-7" aria-hidden />} title="No verification runs yet" action={<RunButton navigateTo={null} />}>
            Make sure your app is running at <Mono>{detail.config?.baseURL}</Mono>, then start a run. Results stream in as each test finishes.
          </EmptyState>
        </Card>
      ) : rows.length === 0 ? (
        <Spinner />
      ) : (
        <div className="grid lg:grid-cols-[minmax(320px,1fr)_minmax(0,1.5fr)] gap-4 items-start">
          <Card padded={false}>
            <div className="p-3 border-b border-line overflow-x-auto">
              <Tabs label="Filter tests by result" value={filter} onChange={setFilter} items={[
                { value: 'all', label: `All ${rows.length}` },
                { value: 'failed', label: `Failed ${counts.failed}` },
                { value: 'passed', label: `Passed ${counts.passed}` },
                { value: 'skipped', label: `Skipped ${counts.skipped}` },
                { value: 'not-run', label: `Not run ${counts.notRun}` },
              ]} />
            </div>
            {filtered.length === 0 ? <EmptyState title="No tests with this result" /> : (
              <ul className="divide-y divide-line max-h-[65vh] overflow-y-auto">
                {filtered.map((r) => {
                  const running = r.status === 'running';
                  return (
                    <li key={r.id}>
                      <button
                        onClick={() => setParams(shownRunId ? { run: shownRunId, test: r.id } : { test: r.id })}
                        aria-current={selectedTest === r.id}
                        className={cx('w-full text-left px-3 py-2.5 hover:bg-card2 flex gap-2.5', selectedTest === r.id && 'bg-card2 shadow-[inset_2px_0_0_var(--kp-accent)]')}
                      >
                        <StatusIcon status={running ? 'running' : r.status} className="mt-0.5" />
                        <span className="flex-1 min-w-0">
                          <span className="flex items-center gap-2"><Mono className="text-muted text-[11.5px] whitespace-nowrap shrink-0">{r.id}</Mono><span className="truncate text-[13px]">{r.name}</span></span>
                          {r.failedStep && <span className="block text-[12px] text-bad truncate">✕ {r.failedStep}</span>}
                          {running && live?.steps[r.id] && <span className="block text-[12px] text-muted truncate kp-pulse">step {live.steps[r.id]!.length + 1}…</span>}
                        </span>
                        <span className="text-[11.5px] text-muted tabular-nums">{r.durationMs !== undefined ? duration(r.durationMs) : ''}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
          <Card padded>
            {current?.result && shownRunId ? (
              <TestDetail test={current.result} runId={shownRunId} />
            ) : current && live?.steps[current.id] ? (
              <div className="space-y-2">
                <p className="font-medium">{current.name} <span className="text-muted text-[12.5px]">(running)</span></p>
                <ol className="text-[12.5px] space-y-1">{live.steps[current.id]!.map((s) => <li key={s.index} className="flex gap-2"><StatusIcon status={s.status} /><span className="font-mono">{s.summary}</span></li>)}</ol>
              </div>
            ) : (
              <EmptyState title="Select a test" >Choose a test to see its steps, expected vs actual values and evidence.</EmptyState>
            )}
          </Card>
        </div>
      )}

      {live && live.logs.length > 0 && (
        <Card title={<span className="flex items-center gap-1.5"><Terminal className="size-4" aria-hidden />Engine log <Mono className="text-muted font-normal">{live.runId}</Mono></span>} actions={<button className="text-[12.5px] text-accent" onClick={() => setShowLog((s) => !s)} aria-expanded={showLog}>{showLog ? 'Hide' : 'Show'}</button>} padded={false}>
          {showLog && (
            <pre className="p-3 font-mono text-[11.5px] leading-relaxed max-h-64 overflow-y-auto" aria-live="polite">
              {live.logs.map((l, i) => <div key={i} className={l.level === 'error' ? 'text-bad' : l.level === 'warn' ? 'text-warn' : 'text-muted'}>{l.at.slice(11, 19)} {l.message}</div>)}
            </pre>
          )}
        </Card>
      )}
    </div>
  );
}

/** What was verified and with what: commit, environment, config and report fingerprint — all read from the run. */
function RunRecord({ report, integrity }: { report: RunReport; integrity: 'intact' | 'modified' | 'unrecorded' | undefined }) {
  const e = report.environment;
  const src = report.source;
  return (
    <details className="mt-2.5 rounded-lg border border-line bg-bg2 text-[12px] group">
      <summary className="px-3 py-1.5 cursor-pointer text-muted hover:text-fg flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium text-fg">Verification record</span>
        {src ? <span>commit <Mono className="text-fg">{src.commit.slice(0, 10)}</Mono> on <Mono>{src.branch}</Mono>{src.dirty && <span className="text-warn"> + uncommitted changes</span>}</span> : <span>not a git repository</span>}
        <span>config <Mono>{report.configHash.slice(0, 10)}</Mono></span>
        {integrity === 'intact' && <span className="text-ok">report unchanged since the run</span>}
        {integrity === 'modified' && <span className="text-bad">report.json was modified after the run</span>}
      </summary>
      <dl className="px-3 pb-2.5 pt-1 grid grid-cols-[130px_minmax(0,1fr)] gap-x-3 gap-y-1">
        <dt className="text-muted">Source</dt><dd>{src ? <><Mono>{src.commit}</Mono> · branch <Mono>{src.branch}</Mono> · {src.dirty ? 'working tree had uncommitted changes, so the commit alone does not reproduce this run' : 'clean working tree'}</> : 'Project is not in a git repository; no commit recorded.'}</dd>
        <dt className="text-muted">Target</dt><dd><Mono>{report.project.baseURL}</Mono></dd>
        <dt className="text-muted">Browser</dt><dd>{e.browser} {e.browserVersion ?? ''} · {e.headless ? 'headless' : 'headed'}</dd>
        <dt className="text-muted">Runtime</dt><dd>KiroProof {e.kiroproofVersion} · Node {e.node} · {e.platform}</dd>
        <dt className="text-muted">Config hash</dt><dd><Mono>{report.configHash}</Mono></dd>
        <dt className="text-muted">Report integrity</dt><dd>{integrity === 'intact' ? 'SHA-256 of report.json matches the fingerprint recorded when the run finished.' : integrity === 'modified' ? 'report.json no longer matches its recorded SHA-256 — treat these results with suspicion.' : 'No fingerprint recorded (run made by an older version).'} <span className="text-muted">A checksum detects edits; it is not a signature.</span></dd>
        <dt className="text-muted">Selection</dt><dd>{report.selection.testIds ? report.selection.testIds.join(', ') : 'all tests'}</dd>
      </dl>
    </details>
  );
}
