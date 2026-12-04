import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowRight, GitCompare, History as HistoryIcon, Trash2 } from 'lucide-react';
import { api, type ApiError, type RunComparison } from '../lib/api';
import { useProject } from '../lib/project';
import { useAsync } from '../lib/useAsync';
import { dateTime, duration } from '../lib/format';
import { Button, Card, ConfirmDialog, EmptyState, ErrorNote, Mono, PageHeader, Spinner, StatusBadge, StatusIcon, useToast } from '../components/ui';
import { HistoryAnalytics } from '../components/Analytics';

function ChangeList({ title, items, tone }: { title: string; items: RunComparison['unchanged']; tone: string }) {
  return (
    <div>
      <h3 className={`text-[12px] uppercase tracking-wider mb-1.5 ${tone}`}>{title} ({items.length})</h3>
      {items.length === 0 ? <p className="text-[12.5px] text-muted">None</p> : (
        <ul className="space-y-1">
          {items.map((i) => (
            <li key={i.testId} className="text-[12.5px] flex items-center gap-2 flex-wrap">
              <Mono>{i.testId}</Mono> <span>{i.name}</span>
              <span className="text-muted inline-flex items-center gap-1">{i.before ? <StatusBadge size="sm" status={i.before} /> : '—'}<ArrowRight className="size-3" aria-hidden />{i.after ? <StatusBadge size="sm" status={i.after} /> : '—'}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Comparison({ base, head }: { base: string; head: string }) {
  const { projectId } = useProject();
  const cmp = useAsync(() => (projectId ? api.compare(projectId, base, head) : Promise.resolve(null)), [projectId, base, head]);
  if (cmp.loading) return <Spinner label="Comparing" />;
  if (cmp.error) return <ErrorNote error={cmp.error} />;
  const c = cmp.data;
  if (!c) return null;
  return (
    <Card title={<span className="flex items-center gap-2"><GitCompare className="size-4" aria-hidden /><Mono>{c.base.runId}</Mono><ArrowRight className="size-3.5" aria-hidden /><Mono>{c.head.runId}</Mono></span>}>
      {c.warnings.length > 0 && (
        <div className="rounded-lg border border-warn/40 bg-warn/10 p-3 mb-4 space-y-1">
          {c.warnings.map((w) => <p key={w} className="text-[12.5px] flex gap-1.5"><AlertTriangle className="size-3.5 text-warn shrink-0 mt-0.5" aria-hidden />{w}</p>)}
        </div>
      )}
      <div className="grid md:grid-cols-2 gap-5">
        <ChangeList title="Newly passing" items={c.newlyPassing} tone="text-ok" />
        <ChangeList title="Newly failing" items={c.newlyFailing} tone="text-bad" />
        {c.otherChanges.length > 0 && <ChangeList title="Other changes" items={c.otherChanges} tone="text-warn" />}
        {c.added.length > 0 && <ChangeList title="Only in newer run" items={c.added} tone="text-accent" />}
        {c.removed.length > 0 && <ChangeList title="Only in older run" items={c.removed} tone="text-muted" />}
        <div>
          <h3 className="text-[12px] uppercase tracking-wider mb-1.5 text-muted">Requirement status changes ({c.requirementChanges.length})</h3>
          {c.requirementChanges.length === 0 ? <p className="text-[12.5px] text-muted">None</p> : (
            <ul className="space-y-1">{c.requirementChanges.map((r) => <li key={r.requirementId} className="text-[12.5px] flex items-center gap-2 flex-wrap"><Mono>{r.requirementId}</Mono> {r.title} <span className="inline-flex items-center gap-1">{r.before ? <StatusBadge size="sm" status={r.before} /> : '—'}<ArrowRight className="size-3" aria-hidden />{r.after ? <StatusBadge size="sm" status={r.after} /> : '—'}</span></li>)}</ul>
          )}
        </div>
      </div>
      <p className="text-[12px] text-muted mt-4">{c.unchanged.length} test(s) unchanged.</p>
    </Card>
  );
}

export function HistoryPage() {
  const { projectId, runs, detail, reloadProject, isRunning, live } = useProject();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [picked, setPicked] = useState<string[]>([]);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!projectId || !detail?.hasConfig) return null;
  const base = params.get('base');
  const head = params.get('head');
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p.slice(-1), id]));
  const repairs = detail.repairs;

  return (
    <div className="space-y-4 kp-in">
      <PageHeader
        title="History"
        description={`${runs.length} run(s) stored in .kiroproof/runs`}
        actions={<Button variant="primary" disabled={picked.length !== 2} icon={<GitCompare className="size-4" aria-hidden />} onClick={() => {
          const [a, b] = [...picked].sort();
          setParams({ base: a!, head: b! });
        }}>Compare selected ({picked.length}/2)</Button>}
      />
      {base && head && <Comparison base={base} head={head} />}
      <HistoryAnalytics projectId={projectId} runs={runs} />
      <Card padded={false}>
        {runs.length === 0 ? (
          <EmptyState icon={<HistoryIcon className="size-7" aria-hidden />} title="No runs yet">Runs started from the dashboard, the CLI or Kiro all appear here.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <caption className="sr-only">Verification runs, newest first</caption>
              <thead className="text-left text-[12px] text-muted"><tr className="border-b border-line">
                <th scope="col" className="pl-4 py-2 w-8"><span className="sr-only">Select for comparison</span></th>
                <th scope="col" className="px-2 py-2 font-medium">Run</th>
                <th scope="col" className="px-2 py-2 font-medium">Date</th>
                <th scope="col" className="px-2 py-2 font-medium">Result</th>
                <th scope="col" className="px-2 py-2 font-medium text-right">Total</th>
                <th scope="col" className="px-2 py-2 font-medium text-right">Passed</th>
                <th scope="col" className="px-2 py-2 font-medium text-right">Failed</th>
                <th scope="col" className="px-2 py-2 font-medium text-right hidden md:table-cell">Duration</th>
                <th scope="col" className="px-2 py-2 font-medium hidden md:table-cell">Source</th>
                <th scope="col" className="pr-4 py-2"><span className="sr-only">Actions</span></th>
              </tr></thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.runId} className="border-b border-line last:border-0 hover:bg-card2">
                    <td className="pl-4 py-2"><input type="checkbox" aria-label={`Select ${r.runId} for comparison`} checked={picked.includes(r.runId)} onChange={() => toggle(r.runId)} disabled={r.corrupted} className="accent-[var(--kp-accent)]" /></td>
                    <td className="px-2 py-2"><Link to={`/verification?run=${r.runId}`} className="font-mono text-[12.5px] text-accent hover:underline">{r.runId}</Link>{r.label && <span className="block text-[11.5px] text-muted">“{r.label}”</span>}</td>
                    <td className="px-2 py-2 text-muted whitespace-nowrap">{dateTime(r.startedAt)}</td>
                    <td className="px-2 py-2">{r.corrupted ? <span className="text-bad text-[12px]">Corrupted report</span> : <StatusBadge size="sm" status={r.status} />}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.summary.total}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-ok">{r.summary.passed}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-bad">{r.summary.failed + r.summary.error || <span className="text-muted">0</span>}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-muted hidden md:table-cell">{duration(r.durationMs)}</td>
                    <td className="px-2 py-2 text-muted hidden md:table-cell">{r.trigger}</td>
                    <td className="pr-4 py-2 text-right">
                      <Button size="sm" variant="ghost" aria-label={`Delete ${r.runId}`} disabled={isRunning && live?.runId === r.runId} onClick={() => setDeleting(r.runId)} icon={<Trash2 className="size-3.5" aria-hidden />} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Repair loop" padded={false}>
        {repairs.length === 0 ? (
          <EmptyState title="No repair attempts recorded">When Kiro fixes a failing test it calls <Mono>record_repair_attempt</Mono>. KiroProof then marks the repair verified only if a later run passes that test.</EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {repairs.map((r) => (
              <li key={r.id} className="px-4 py-3 text-[13px] space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <StatusBadge size="sm" status={r.outcome} />
                  <Mono>{r.testId}</Mono><span className="text-muted">({r.requirementId})</span>
                  <span className="text-muted text-[12px] ml-auto">{dateTime(r.recordedAt)} · reported by {r.reportedBy}</span>
                </div>
                <p>{r.summary}</p>
                <p className="text-[12px] text-muted flex items-center gap-1.5 flex-wrap">
                  <StatusIcon status="failed" /> failure in <Link className="font-mono text-accent" to={`/verification?run=${r.failedRunId}&test=${r.testId}`}>{r.failedRunId}</Link>
                  {r.files.length > 0 && <> · files: <Mono>{r.files.join(', ')}</Mono></>}
                  {r.verifiedByRunId && <> · outcome from <Link className="font-mono text-accent" to={`/verification?run=${r.verifiedByRunId}&test=${r.testId}`}>{r.verifiedByRunId}</Link></>}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <ConfirmDialog
        open={!!deleting}
        title="Delete this run?"
        body={<>Run <Mono>{deleting}</Mono> and all its evidence (screenshots, traces, logs) will be permanently deleted from disk.</>}
        confirmLabel="Delete run"
        busy={busy}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          setBusy(true);
          try {
            await api.deleteRun(projectId, deleting);
            toast.push({ tone: 'success', title: `Deleted ${deleting}` });
            setPicked((p) => p.filter((x) => x !== deleting));
            await reloadProject();
          } catch (e) {
            toast.push({ tone: 'error', title: (e as ApiError).message });
          } finally {
            setBusy(false);
            setDeleting(null);
          }
        }}
      />
    </div>
  );
}
