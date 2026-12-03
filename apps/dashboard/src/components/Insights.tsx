import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CircleSlash, FlaskConical, ListChecks, TrendingDown, TrendingUp } from 'lucide-react';
import { api, type RequirementDTO, type RunReport, type RunSummaryRecord } from '../lib/api';
import { useAsync } from '../lib/useAsync';
import { plural, requirementDisplayStatus } from '../lib/format';
import { Card, EmptyState, Mono, StatusIcon, cx } from './ui';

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

/** Coverage bar + the "tests passed ≠ requirements verified" explanation, all computed from stored results. */
export function CoverageCard({ reqs, report }: { reqs: RequirementDTO[]; report: RunReport | null }) {
  const c = tally(reqs);
  const total = Math.max(1, reqs.length);
  const executed = report ? report.tests.filter((t) => t.status !== 'skipped' && t.status !== 'not-run').length : 0;
  const passed = report?.summary.passed ?? 0;
  const criteria = reqs.flatMap((r) => r.criteria);
  const proven = criteria.filter((x) => x.status === 'verified').length;
  return (
    <Card title={<span className="flex items-center gap-1.5"><ListChecks className="size-4 text-accent" aria-hidden />Requirement coverage</span>} actions={<Link to="/requirements" className="text-[12.5px] text-accent hover:underline">Requirements</Link>}>
      <div className="flex h-3 rounded-full overflow-hidden bg-bg2" role="img" aria-label={SEGMENTS.map((s) => `${c[s.key]} ${s.label.toLowerCase()}`).join(', ')}>
        {SEGMENTS.map((s) => c[s.key] > 0 && <div key={s.key} className={cx(s.cls, 'h-full transition-all duration-500')} style={{ width: `${(c[s.key] / total) * 100}%` }} title={`${s.label}: ${c[s.key]}`} />)}
      </div>
      <dl className="mt-3 grid grid-cols-2 sm:grid-cols-5 gap-2">
        {SEGMENTS.map((s) => (
          <Link key={s.key} to={`/requirements?status=${s.key}`} className="rounded-lg border border-line px-3 py-2 hover:border-muted/50 hover:bg-card2 transition-colors">
            <dt className="text-[11.5px] text-muted flex items-center gap-1.5"><span className={cx('size-2 rounded-full', s.cls)} aria-hidden />{s.label}</dt>
            <dd className={cx('text-[20px] font-semibold tabular-nums', c[s.key] ? s.text : 'text-muted/60')}>{c[s.key]}<span className="text-[12px] text-muted font-normal"> / {reqs.length}</span></dd>
          </Link>
        ))}
      </dl>
      <div className="mt-4 grid sm:grid-cols-3 gap-3 text-[12.5px]">
        <div className="rounded-lg bg-bg2 px-3 py-2.5">
          <p className="text-muted">Tests passed (last run)</p>
          <p className="text-[16px] font-semibold tabular-nums">{report ? `${passed} / ${report.summary.total}` : '—'}</p>
          <p className="text-muted text-[11.5px]">{report ? `${executed} executed` : 'No completed run'}</p>
        </div>
        <div className="rounded-lg bg-bg2 px-3 py-2.5">
          <p className="text-muted">Requirements verified</p>
          <p className="text-[16px] font-semibold tabular-nums">{c.verified} / {reqs.length}</p>
          <p className="text-muted text-[11.5px]">{c.partial ? `+ ${c.partial} partially: tests passed, some criteria untested` : 'all tests passed and every criterion covered'}</p>
        </div>
        <div className="rounded-lg bg-bg2 px-3 py-2.5">
          <p className="text-muted">Acceptance criteria proven</p>
          <p className="text-[16px] font-semibold tabular-nums">{criteria.length ? `${proven} / ${criteria.length}` : '—'}</p>
          <p className="text-muted text-[11.5px]">{criteria.length ? 'criteria linked to a passing test' : 'no criteria declared'}</p>
        </div>
      </div>
      <p className="mt-3 text-[12px] text-muted leading-relaxed">
        <strong className="text-fg font-medium">Passing tests are not proof that requirements are met.</strong> A test proves only the steps it ran. A requirement counts as verified only when all of its linked tests passed in the latest run and every acceptance criterion is covered by a test. If tests pass but a criterion has no test, it is shown as partially verified. Requirements with no tests or vague wording stay listed below until something actually checks them.
      </p>
    </Card>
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
