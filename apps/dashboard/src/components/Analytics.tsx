import { Link } from 'react-router-dom';
import { BarChart3 } from 'lucide-react';
import { api, type RunReport, type RunSummaryRecord } from '../lib/api';
import { useAsync } from '../lib/useAsync';
import { duration } from '../lib/format';
import { Card, EmptyState, Mono, Spinner, cx } from './ui';

const WINDOW = 15;
const executed = (s: string) => s === 'passed' || s === 'failed' || s === 'error';

interface TestStats { id: string; name: string; runs: number; fails: number; durations: number[]; flips: number; retriedFlaky: number }

/** Aggregates over the last stored reports. Every number is counted from those reports; nothing is estimated. */
function aggregate(reports: RunReport[]) {
  const chronological = [...reports].reverse();
  const stats = new Map<string, TestStats>();
  const last = new Map<string, { status: string; config: string }>();
  for (const r of chronological) {
    for (const t of r.tests) {
      if (!executed(t.status)) continue;
      const s = stats.get(t.id) ?? { id: t.id, name: t.name, runs: 0, fails: 0, durations: [], flips: 0, retriedFlaky: 0 };
      s.runs += 1;
      if (t.status !== 'passed') s.fails += 1;
      else s.durations.push(t.durationMs);
      if (t.flaky) s.retriedFlaky += 1;
      const prev = last.get(t.id);
      // A result change under an identical config hash: either flakiness or an application code change.
      if (prev && prev.config === r.configHash && (prev.status === 'passed') !== (t.status === 'passed')) s.flips += 1;
      last.set(t.id, { status: t.status, config: r.configHash });
      stats.set(t.id, s);
    }
  }
  const all = [...stats.values()];
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  return {
    failing: all.filter((s) => s.fails > 0).sort((a, b) => b.fails / b.runs - a.fails / a.runs || b.fails - a.fails).slice(0, 6),
    slowest: all.filter((s) => s.durations.length).map((s) => ({ ...s, avg: avg(s.durations) })).sort((a, b) => b.avg - a.avg).slice(0, 6),
    unstable: all.filter((s) => s.flips > 0 || s.retriedFlaky > 0).sort((a, b) => b.flips + b.retriedFlaky - (a.flips + a.retriedFlaky)).slice(0, 6),
  };
}

export function HistoryAnalytics({ projectId, runs }: { projectId: string; runs: RunSummaryRecord[] }) {
  const completed = runs.filter((r) => !r.corrupted && r.status !== 'running').slice(0, WINDOW);
  const key = completed.map((r) => r.runId).join(',');
  const reports = useAsync(() => Promise.all(completed.map((r) => api.run(projectId, r.runId).catch(() => null))).then((xs) => xs.filter((x): x is RunReport => !!x)), [projectId, key]);
  if (completed.length === 0) return null;
  const trend = [...completed].reverse();
  const a = reports.data ? aggregate(reports.data) : null;
  const avgRun = Math.round(completed.reduce((n, r) => n + r.durationMs, 0) / completed.length);
  const passRate = Math.round((completed.filter((r) => r.status === 'passed').length / completed.length) * 100);
  const list = (title: string, note: string, items: { id: string; name: string; value: string; tone?: string }[]) => (
    <div className="min-w-0">
      <h3 className="text-[11px] uppercase tracking-wider text-muted">{title}</h3>
      <p className="text-[11px] text-muted mb-1.5">{note}</p>
      {items.length === 0 ? <p className="text-[12.5px] text-muted">None in this window.</p> : (
        <ul className="space-y-1">
          {items.map((it) => (
            <li key={it.id} className="flex items-center gap-2 text-[12.5px]">
              <Mono className="text-fg shrink-0">{it.id}</Mono>
              <span className="truncate text-muted">{it.name}</span>
              <span className={cx('ml-auto tabular-nums shrink-0', it.tone)}>{it.value}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
  return (
    <Card title={<span className="flex items-center gap-1.5"><BarChart3 className="size-4 text-accent" aria-hidden />Test analytics · last {completed.length} run{completed.length === 1 ? '' : 's'}</span>}>
      <div className="flex flex-wrap items-end gap-6">
        <div>
          <p className="text-[11px] uppercase tracking-wider text-muted mb-1.5">Pass rate per run (oldest → newest)</p>
          <div className="flex items-end gap-1 h-12" role="img" aria-label={trend.map((r) => `${r.runId}: ${r.summary.passed}/${r.summary.total}`).join(', ')}>
            {trend.map((r) => {
              const ratio = r.summary.total ? r.summary.passed / r.summary.total : 0;
              return (
                <Link key={r.runId} to={`/verification?run=${r.runId}`} title={`${r.runId}: ${r.summary.passed}/${r.summary.total} passed`} className="w-3 rounded-sm bg-bg2 flex flex-col justify-end h-full hover:ring-1 hover:ring-accent">
                  <span className={cx('block rounded-sm', r.status === 'passed' ? 'bg-ok' : 'bg-bad')} style={{ height: `${Math.max(6, ratio * 100)}%` }} />
                </Link>
              );
            })}
          </div>
        </div>
        <dl className="flex gap-6 text-[12.5px]">
          <div><dt className="text-muted">Runs fully passing</dt><dd className="text-[18px] font-semibold tabular-nums">{passRate}%</dd></div>
          <div><dt className="text-muted">Average run duration</dt><dd className="text-[18px] font-semibold tabular-nums">{duration(avgRun)}</dd></div>
        </dl>
      </div>
      {reports.loading && !a ? <div className="mt-4"><Spinner /></div> : a ? (
        <div className="mt-5 grid md:grid-cols-3 gap-5">
          {list('Most frequently failing', 'failed or errored ÷ times executed', a.failing.map((s) => ({ id: s.id, name: s.name, value: `${s.fails}/${s.runs}`, tone: 'text-bad' })))}
          {list('Slowest tests', 'average duration of passing executions', a.slowest.map((s) => ({ id: s.id, name: s.name, value: duration(Math.round(s.avg)) })))}
          {list('Unstable results', 'pass/fail changed with an unchanged config, or passed only on retry — flakiness or a code change', a.unstable.map((s) => ({ id: s.id, name: s.name, value: `${s.flips} change${s.flips === 1 ? '' : 's'}${s.retriedFlaky ? ` · ${s.retriedFlaky} retry pass` : ''}`, tone: 'text-warn' })))}
        </div>
      ) : <EmptyState title="Could not load run reports" />}
    </Card>
  );
}
