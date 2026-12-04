import { Fragment, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, GitBranch, Network } from 'lucide-react';
import { api, type RequirementDTO, type RunReport, type TestResult } from '../lib/api';
import { useProject } from '../lib/project';
import { useAsync } from '../lib/useAsync';
import { requirementDisplayStatus } from '../lib/format';
import { Button, Card, cx, EmptyState, Mono, PageHeader, Spinner, StatusBadge, StatusIcon, Tabs } from '../components/ui';

type View = 'all' | 'gaps';

interface Row {
  req: RequirementDTO;
  criterion: { number: number; text: string; status: string } | null;
  testId: string | null;
  testName: string;
  result: TestResult | undefined;
  /** Why there is no evidence, when there isn't any. */
  gap?: string;
}

/** One row per requirement → criterion → test link, built only from stored config and the latest stored run. */
function buildRows(reqs: RequirementDTO[], report: RunReport | null): Row[] {
  const results = new Map(report?.tests.map((t) => [t.id, t]) ?? []);
  const rows: Row[] = [];
  for (const req of reqs) {
    const name = (id: string) => req.tests.find((t) => t.id === id)?.name ?? id;
    if (req.tests.length === 0) {
      rows.push({ req, criterion: null, testId: null, testName: '', result: undefined, gap: 'No tests verify this requirement' });
      continue;
    }
    if (req.criteria.length) {
      for (const c of req.criteria) {
        if (c.testIds.length === 0) rows.push({ req, criterion: c, testId: null, testName: '', result: undefined, gap: 'No test declares this criterion' });
        for (const id of c.testIds) rows.push({ req, criterion: c, testId: id, testName: name(id), result: results.get(id) });
      }
      // Tests linked to the requirement but to none of its criteria still count as evidence for the requirement.
      const linked = new Set(req.criteria.flatMap((c) => c.testIds));
      for (const t of req.tests.filter((t) => !linked.has(t.id))) rows.push({ req, criterion: null, testId: t.id, testName: t.name, result: results.get(t.id) });
    } else {
      for (const t of req.tests) rows.push({ req, criterion: null, testId: t.id, testName: t.name, result: results.get(t.id) });
    }
  }
  return rows;
}

const csvCell = (v: string | number) => {
  const s = String(v);
  // Neutralise spreadsheet formula injection and quote everything.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

function toCsv(rows: Row[], runId: string | null): string {
  const head = ['Requirement', 'Title', 'Requirement status', 'Criterion', 'Criterion text', 'Criterion status', 'Test', 'Test name', 'Latest result', 'Failed step', 'Evidence items', 'Run'];
  const lines = rows.map((r) => [
    r.req.id, r.req.title, requirementDisplayStatus(r.req),
    r.criterion ? r.criterion.number : '', r.criterion?.text ?? '', r.criterion?.status ?? '',
    r.testId ?? '', r.testName, r.testId ? r.result?.status ?? 'not-run' : 'no test',
    r.result?.failure ? `${r.result.failure.stepIndex + 1}: ${r.result.failure.stepSummary}` : '',
    r.result?.evidence.length ?? 0, runId ?? '',
  ].map(csvCell).join(','));
  return [head.map(csvCell).join(','), ...lines].join('\r\n');
}

export function Traceability() {
  const { detail, projectId } = useProject();
  const [view, setView] = useState<View>('all');
  const latestId = detail?.hasConfig ? detail.latestRunId : null;
  const latest = useAsync(() => (projectId && latestId ? api.run(projectId, latestId) : Promise.resolve(null)), [projectId, latestId]);
  const reqs = useMemo(() => (detail?.hasConfig ? detail.requirements : []), [detail]);
  const rows = useMemo(() => buildRows(reqs, latest.data ?? null), [reqs, latest.data]);
  if (!detail?.hasConfig || !projectId) return null;
  if (latest.loading && latestId && !latest.data) return <Spinner />;
  const report = latest.data ?? null;
  const shown = view === 'gaps' ? rows.filter((r) => r.gap || !r.result || r.result.status !== 'passed') : rows;
  const linked = rows.filter((r) => r.testId);
  const withEvidence = linked.filter((r) => r.result && r.result.status !== 'not-run' && r.result.status !== 'skipped');
  const gaps = rows.filter((r) => r.gap).length;

  const download = () => {
    const blob = new Blob(['﻿' + toCsv(rows, report?.runId ?? null)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `kiroproof-traceability-${report?.runId ?? 'no-run'}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  // Group rows by requirement for the matrix.
  const groups = reqs.map((req) => ({ req, rows: shown.filter((r) => r.req.id === req.id) })).filter((g) => g.rows.length > 0);

  return (
    <div className="space-y-4 kp-in">
      <PageHeader
        title="Traceability"
        description={<>Requirement → acceptance criterion → test → latest result → evidence{report ? <> · results from <Link className="font-mono text-accent hover:underline" to={`/verification?run=${report.runId}`}>{report.runId}</Link></> : ' · no completed run yet'}</>}
        actions={<Button icon={<Download className="size-4" aria-hidden />} onClick={download}>Export CSV</Button>}
      />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          ['Requirements', reqs.length, ''],
          ['Requirement ↔ test links', linked.length, ''],
          ['Links with executed evidence', `${withEvidence.length} / ${linked.length}`, ''],
          ['Gaps (no test)', gaps, gaps ? 'text-warn' : 'text-ok'],
        ].map(([k, v, c]) => (
          <div key={k as string} className="rounded-xl border border-line bg-card px-4 py-3">
            <p className="text-[12px] text-muted">{k}</p>
            <p className={cx('text-[22px] font-semibold tabular-nums', c as string)}>{v}</p>
          </div>
        ))}
      </div>

      <Card
        title={<span className="flex items-center gap-1.5"><Network className="size-4 text-accent" aria-hidden />Requirement-to-evidence matrix</span>}
        actions={<Tabs label="Rows to show" value={view} onChange={setView} items={[{ value: 'all', label: `All ${rows.length}` }, { value: 'gaps', label: `Not proven ${rows.filter((r) => r.gap || !r.result || r.result.status !== 'passed').length}` }]} />}
        padded={false}
      >
        {groups.length === 0 ? (
          <EmptyState title={view === 'gaps' ? 'Nothing unproven' : 'No requirements yet'}>{view === 'gaps' ? 'Every criterion has a test and every linked test passed in the latest run.' : 'Add or import requirements to build the matrix.'}</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead className="text-muted text-left">
                <tr className="border-b border-line">
                  <th scope="col" className="px-4 py-2 font-medium">Requirement</th>
                  <th scope="col" className="px-2 py-2 font-medium">Acceptance criterion</th>
                  <th scope="col" className="px-2 py-2 font-medium">Test</th>
                  <th scope="col" className="px-2 py-2 font-medium">Latest result</th>
                  <th scope="col" className="px-4 py-2 font-medium">Evidence</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => (
                  <Fragment key={g.req.id}>
                    {g.rows.map((r, i) => (
                      <tr key={`${r.req.id}-${r.criterion?.number ?? 'x'}-${r.testId ?? i}`} className={cx('align-top hover:bg-card2 transition-colors', i === g.rows.length - 1 && 'border-b border-line')}>
                        {i === 0 && (
                          <td rowSpan={g.rows.length} className="px-4 py-2.5 border-r border-line/60 w-[22%]">
                            <Link to={`/requirements?req=${r.req.id}`} className="font-mono text-accent hover:underline">{r.req.id}</Link>
                            <p className="font-medium">{r.req.title}</p>
                            <div className="mt-1"><StatusBadge size="sm" status={requirementDisplayStatus(r.req)} /></div>
                          </td>
                        )}
                        <td className="px-2 py-2.5 w-[30%]">
                          {r.criterion ? <span className="flex gap-1.5"><span className="font-mono text-muted shrink-0">#{r.criterion.number}</span><span>{r.criterion.text}</span></span> : <span className="text-muted">{r.req.criteria.length ? 'Not linked to a criterion' : '—'}</span>}
                        </td>
                        <td className="px-2 py-2.5">
                          {r.testId ? (
                            <Link to={report ? `/verification?run=${report.runId}&test=${r.testId}` : `/requirements?req=${r.req.id}`} className="hover:text-accent">
                              <Mono className="text-fg">{r.testId}</Mono> <span className="text-muted">{r.testName}</span>
                            </Link>
                          ) : <span className="text-warn">{r.gap}</span>}
                        </td>
                        <td className="px-2 py-2.5 whitespace-nowrap">
                          {r.testId ? <span className="inline-flex items-center gap-1.5"><StatusIcon status={r.result?.status ?? 'not-run'} />{r.result?.status ?? 'not run'}</span> : <span className="text-muted">—</span>}
                          {r.result?.failure && <span className="block text-[11.5px] text-bad truncate max-w-[16rem]">step {r.result.failure.stepIndex + 1}: {r.result.failure.stepSummary}</span>}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          {r.result && r.result.evidence.length > 0 && report ? (
                            <Link className="text-accent hover:underline" to={`/evidence?run=${report.runId}&test=${r.testId}`}>{r.result.evidence.length} item{r.result.evidence.length === 1 ? '' : 's'}</Link>
                          ) : r.result && r.result.status === 'passed' ? (
                            <span className="text-muted" title="The passing result itself is the evidence; screenshots are captured on failure by default">pass record</span>
                          ) : <span className="text-muted">—</span>}
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-[12px] text-muted flex items-start gap-1.5"><GitBranch className="size-3.5 mt-0.5 shrink-0" aria-hidden /><span>Links come from <Mono>kiroproof.config.json</Mono> (tests under a requirement, and their <Mono>"criteria": [n]</Mono>); results and evidence come only from the latest stored run. A criterion is proven only when a test that declares it passed.</span></p>
    </div>
  );
}
