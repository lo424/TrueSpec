import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CircleSlash, FlaskConical, TrendingDown, TrendingUp } from 'lucide-react';
import { api, type RequirementDTO, type RunReport, type RunSummaryRecord } from '../lib/api';
import { useAsync } from '../lib/useAsync';
import { plural, requirementDisplayStatus } from '../lib/format';
import { Card, EmptyState, Mono, StatusIcon, cx } from './ui';
import type React from 'react';

/** Requirement status counts from the project's latest completed run (same source as the Requirements page). */
function tally(reqs: RequirementDTO[]) {
  const c = { verified: 0, partial: 0, failed: 0, 'not-run': 0, untested: 0 };
  for (const r of reqs) c[requirementDisplayStatus(r) as keyof typeof c] += 1;
  return c;
}

const SEGMENTS = [
  { key: 'verified', label: 'Verified', cls: 'bg-ok', text: 'text-ok' },
  { key: 'partial', label: 'Partially verified', cls: 'bg-warn/60', text: 'text-warn' },
  { key: 'failed', label: 'Failed', cls: 'bg-bad', text: 'text-bad' },
  { key: 'not-run', label: 'Not run', cls: 'bg-muted/50', text: 'text-muted' },
  { key: 'untested', label: 'No tests', cls: 'bg-warn', text: 'text-warn' },
] as const;

/**
 * The one question the Overview answers first: is the spec proven? Everything here is computed from the stored
 * requirements and the latest stored run — the same data the Requirements and Verification pages use.
 */
export function VerdictHero({ reqs, report, aside }: { reqs: RequirementDTO[]; report: RunReport | null; aside?: React.ReactNode }) {
  const c = tally(reqs);
  const total = Math.max(1, reqs.length);
  const criteria = reqs.flatMap((r) => r.criteria);
  const proven = criteria.filter((x) => x.status === 'verified').length;
  const unclear = reqs.filter((r) => r.ambiguities.length > 0).length;
  const allProven = reqs.length > 0 && c.verified === reqs.length;
  return (
    <section aria-labelledby="verdict" className="kp-hero rounded-2xl border border-line bg-card overflow-hidden">
      <div className="grid lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="p-5 sm:p-6">
          <p className="kp-label">Is the spec proven?</p>
          <h2 id="verdict" className="mt-1.5 text-[26px] sm:text-[30px] font-semibold tracking-tight leading-tight">
            {!report ? <>Not verified yet</> : <><span className={allProven ? 'text-accent' : ''}>{c.verified} of {reqs.length}</span> requirements proven</>}
          </h2>
          <p className="mt-1 text-[13.5px] text-muted">
            {!report ? 'Run verification to prove requirements with real browser tests.' : (
              <>
                {report.summary.passed}/{report.summary.total} tests passed
                {criteria.length > 0 && <> · {proven}/{criteria.length} acceptance criteria proven</>}
                {unclear > 0 && <> · <span className="text-warn">{unclear} need{unclear === 1 ? 's' : ''} clarification</span></>}
              </>
            )}
          </p>
          <div className="mt-4 flex h-2.5 rounded-full overflow-hidden bg-bg2" role="img" aria-label={SEGMENTS.map((s) => `${c[s.key]} ${s.label.toLowerCase()}`).join(', ')}>
            {SEGMENTS.map((s) => c[s.key] > 0 && <div key={s.key} className={cx(s.cls, 'h-full transition-all duration-500')} style={{ width: `${(c[s.key] / total) * 100}%` }} title={`${s.label}: ${c[s.key]}`} />)}
          </div>
          <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]">
            {SEGMENTS.map((s) => (
              <li key={s.key}>
                <Link to={`/requirements?status=${s.key}`} className={cx('inline-flex items-center gap-1.5 hover:text-fg transition-colors', c[s.key] ? 'text-fg' : 'text-muted/70')}>
                  <span className={cx('size-2 rounded-full', s.cls)} aria-hidden />{s.label} <span className="tabular-nums font-semibold">{c[s.key]}</span>
                </Link>
              </li>
            ))}
          </ul>
          <details className="mt-3 text-[12px] text-muted">
            <summary className="cursor-pointer hover:text-fg w-fit">Why passing tests are not the same as proven requirements</summary>
            <p className="mt-1.5 leading-relaxed max-w-2xl">A test proves only the steps it ran. A requirement is <strong className="text-fg font-medium">proven</strong> when every linked test passed in the latest run and every acceptance criterion is covered by a test. If tests pass but a criterion has no test, it is <strong className="text-fg font-medium">partially verified</strong>. Vague requirements are flagged instead of being counted.</p>
          </details>
        </div>
        {aside && <div className="border-t lg:border-t-0 lg:border-l kp-stitch bg-bg2/40 p-5 sm:p-6">{aside}</div>}
      </div>
    </section>
  );
}

type Item = { key: string; icon: React.ReactNode; title: React.ReactNode; detail?: React.ReactNode; to: string; cta: string };

/** Everything that keeps the project from being fully proven, grouped by kind. Only real, stored facts. */
export function AttentionCard({ reqs, report }: { reqs: RequirementDTO[]; report: RunReport | null }) {
  const failing = report?.tests.filter((t) => t.status === 'failed' || t.status === 'error') ?? [];
  const groups: { label: string; items: Item[] }[] = [
    {
      label: 'Failing tests',
      items: failing.map((t) => ({
        key: t.id,
        icon: <StatusIcon status={t.status} />,
        title: <><Mono className="text-fg">{t.id}</Mono> {t.name} <span className="text-muted">· {t.requirementId}</span></>,
        detail: t.failure ? <>Step {t.failure.stepIndex + 1} <Mono>{t.failure.stepSummary}</Mono>{t.failure.actual ? <> — <span className="text-bad">{t.failure.actual}</span></> : null}</> : undefined,
        to: `/evidence?run=${report!.runId}&test=${t.id}`,
        cta: 'Evidence',
      })),
    },
    {
      label: 'Needs clarification',
      items: reqs.filter((r) => r.ambiguities.length > 0).map((r) => ({
        key: r.id,
        icon: <AlertTriangle className="size-4 text-warn" aria-hidden />,
        title: <><Mono className="text-fg">{r.id}</Mono> {r.title}</>,
        detail: <>“{r.ambiguities.map((a) => a.term).join('”, “')}” — {r.ambiguities[0]?.reason}</>,
        to: `/requirements?req=${r.id}`,
        cta: 'Review',
      })),
    },
    {
      label: 'No tests',
      items: reqs.filter((r) => r.tests.length === 0).map((r) => ({
        key: r.id,
        icon: <CircleSlash className="size-4 text-warn" aria-hidden />,
        title: <><Mono className="text-fg">{r.id}</Mono> {r.title}</>,
        detail: 'Nothing verifies this requirement yet.',
        to: `/requirements?req=${r.id}`,
        cta: 'Add tests',
      })),
    },
    {
      label: 'Incomplete criteria coverage',
      items: reqs.flatMap((r) => {
        const missing = r.criteria.filter((x) => x.status === 'untested');
        if (!missing.length || r.tests.length === 0) return [];
        return [{
          key: r.id,
          icon: <FlaskConical className="size-4 text-warn" aria-hidden />,
          title: <><Mono className="text-fg">{r.id}</Mono> {r.title} <span className="text-muted">· {r.criteria.length - missing.length}/{r.criteria.length} criteria tested</span></>,
          detail: <>No test for: {missing.map((m) => `#${m.number} ${m.text}`).join('; ')}</>,
          to: `/requirements?req=${r.id}`,
          cta: 'Criteria',
        }];
      }),
    },
  ].filter((g) => g.items.length > 0);
  const count = groups.reduce((n, g) => n + g.items.length, 0);
  return (
    <Card title={<span className="flex items-center gap-2">Needs attention {count > 0 && <span className="rounded-full bg-warn/15 text-warn text-[11px] px-1.5 tabular-nums">{count}</span>}</span>} padded={false}>
      {groups.length === 0 ? (
        <EmptyState title={report ? 'Nothing needs attention' : 'No results yet'}>
          {report ? 'Every requirement has tests, every criterion is covered, and every executed test passed.' : 'Run verification to see failures here. Requirement gaps are listed as soon as requirements exist.'}
        </EmptyState>
      ) : (
        <div className="divide-y divide-line">
          {groups.map((g) => (
            <section key={g.label} aria-label={g.label}>
              <h3 className="px-4 pt-3 pb-1 text-[11px] uppercase tracking-wider text-muted">{g.label} · {g.items.length}</h3>
              <ul className="pb-1.5">
                {g.items.map((it) => (
                  <li key={it.key}>
                    <Link to={it.to} className="group flex items-start gap-2.5 px-4 py-2 hover:bg-card2 transition-colors">
                      <span className="mt-0.5 shrink-0">{it.icon}</span>
                      <span className="flex-1 min-w-0 text-[13px]">
                        <span className="block truncate">{it.title}</span>
                        {it.detail && <span className="block text-[12px] text-muted truncate">{it.detail}</span>}
                      </span>
                      <span className="text-[12px] text-accent opacity-70 group-hover:opacity-100 inline-flex items-center gap-0.5 shrink-0">{it.cta}<ArrowRight className="size-3" aria-hidden /></span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Card>
  );
}

/** "Compared with the previous run" line, from the real comparison endpoint. */
export function RunDelta({ projectId, report, runs }: { projectId: string; report: RunReport; runs: RunSummaryRecord[] }) {
  const idx = runs.findIndex((r) => r.runId === report.runId);
  const prev = idx >= 0 ? runs.slice(idx + 1).find((r) => !r.corrupted && r.status !== 'running') : undefined;
  const cmp = useAsync(() => (prev ? api.compare(projectId, prev.runId, report.runId) : Promise.resolve(null)), [projectId, prev?.runId, report.runId]);
  if (!prev) return <p className="text-[12.5px] text-muted">First run — nothing to compare with yet.</p>;
  const c = cmp.data;
  if (!c) return <p className="text-[12.5px] text-muted">Comparing with <Mono>{prev.runId}</Mono>…</p>;
  return (
    <p className="text-[12.5px] text-muted flex flex-wrap items-center gap-x-3 gap-y-1">
      <span>vs previous <Link className="font-mono text-accent hover:underline" to={`/verification?run=${prev.runId}`}>{prev.runId}</Link>:</span>
      <span className={cx('inline-flex items-center gap-1', c.newlyPassing.length > 0 && 'text-ok')}><TrendingUp className="size-3.5" aria-hidden />{plural(c.newlyPassing.length, 'newly passing test')}</span>
      <span className={cx('inline-flex items-center gap-1', c.newlyFailing.length > 0 && 'text-bad')}><TrendingDown className="size-3.5" aria-hidden />{plural(c.newlyFailing.length, 'newly failing test')}</span>
      {!c.sameConfig && <span className="text-warn">config changed between runs</span>}
      <Link className="text-accent hover:underline" to={`/history?base=${prev.runId}&head=${report.runId}`}>Details</Link>
    </p>
  );
}
