import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FileSearch, ScrollText } from 'lucide-react';
import { api, type Evidence } from '../lib/api';
import { useProject } from '../lib/project';
import { useAsync } from '../lib/useAsync';
import { dateTime } from '../lib/format';
import { EvidenceThumb, ScreenshotViewer, TestDetail } from '../components/TestDetail';
import { Card, cx, EmptyState, ErrorNote, Mono, Modal, PageHeader, Spinner, StatusBadge, StatusIcon, Tabs } from '../components/ui';

type Kind = 'all' | 'screenshot' | 'trace' | 'console' | 'accessibility';

export function EvidencePage() {
  const { projectId, detail, runs } = useProject();
  const [params, setParams] = useSearchParams();
  const runId = params.get('run') ?? (detail?.hasConfig ? detail.latestRunId : null);
  const testId = params.get('test');
  const [kind, setKind] = useState<Kind>('all');
  const [viewing, setViewing] = useState<Evidence | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const report = useAsync(() => (projectId && runId ? api.run(projectId, runId) : Promise.resolve(null)), [projectId, runId]);
  const log = useAsync(() => (logOpen && projectId && runId ? fetch(api.fileUrl(projectId, runId, 'logs/run.log')).then((r) => (r.ok ? r.text() : Promise.reject(new Error('Log file not found')))) : Promise.resolve('')), [logOpen, projectId, runId]);

  const items = useMemo(() => (report.data?.tests ?? []).flatMap((t) => t.evidence.map((e) => ({ e, t }))), [report.data]);
  if (!projectId || !detail?.hasConfig) return null;
  if (!runId) {
    return (
      <div className="kp-in">
        <PageHeader title="Evidence" />
        <Card><EmptyState icon={<FileSearch className="size-7" aria-hidden />} title="No evidence yet">Evidence is captured during verification runs: screenshots on failure, Playwright traces, browser console and accessibility results.</EmptyState></Card>
      </div>
    );
  }
  const r = report.data;
  const failing = r?.tests.filter((t) => t.status === 'failed' || t.status === 'error') ?? [];
  const withEvidence = r?.tests.filter((t) => !failing.includes(t) && t.evidence.length > 0) ?? [];
  const withoutEvidence = r?.tests.filter((t) => !failing.includes(t) && t.evidence.length === 0) ?? [];
  const shots = items.filter(({ e }) => e.type === 'screenshot');
  const viewingTest = viewing ? r?.tests.find((t) => t.id === viewing.testId) : undefined;
  const shown = items.filter(({ e }) => kind === 'all' || e.type === kind);
  const selected = r?.tests.find((t) => t.id === testId) ?? null;

  return (
    <div className="space-y-4 kp-in">
      <PageHeader
        title="Evidence"
        description={r ? <>Run <Mono>{r.runId}</Mono> · {dateTime(r.startedAt)} · {items.length} item(s)</> : 'Loading run…'}
        actions={<>
          <select aria-label="Select run" className="h-9 rounded-lg border border-line bg-card2 px-2 text-[13px] font-mono" value={runId} onChange={(e) => setParams({ run: e.target.value })}>
            {runs.map((x) => <option key={x.runId} value={x.runId}>{x.runId} — {x.status}</option>)}
          </select>
          <button className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-line bg-card2 text-[13.5px] hover:border-muted/60" onClick={() => setLogOpen(true)}><ScrollText className="size-4" aria-hidden />Execution log</button>
        </>}
      />
      {report.error && <ErrorNote error={report.error} onRetry={report.reload} />}
      {!r && !report.error && <Spinner />}
      {r && (
        <div className="grid lg:grid-cols-[280px_minmax(0,1fr)] gap-4 items-start">
          <Card title="Tests in this run" padded={false}>
            {r.tests.length === 0 ? <EmptyState title="No tests in this run">{r.runError?.message}</EmptyState> : (
              <div className="max-h-[70vh] overflow-y-auto">
                {([['Failed', failing], ['With evidence', withEvidence], ['No evidence captured', withoutEvidence]] as const).filter(([, list]) => list.length > 0).map(([label, list]) => (
                  <section key={label} aria-label={label}>
                    <h3 className="px-3 pt-3 pb-1 text-[11px] uppercase tracking-wider text-muted">{label} · {list.length}</h3>
                    <ul>
                      {list.map((t) => (
                        <li key={t.id}>
                          <button className={cx('w-full text-left px-3 py-2 hover:bg-card2 transition-colors', testId === t.id && 'bg-card2 shadow-[inset_2px_0_0_var(--kp-accent)]')} aria-current={testId === t.id} onClick={() => setParams({ run: r.runId, test: t.id })}>
                            <span className="flex items-center gap-1.5 text-[13px]"><StatusIcon status={t.status} /><Mono>{t.id}</Mono><span className="ml-auto text-[11px] text-muted tabular-nums">{t.evidence.length ? `${t.evidence.length} item${t.evidence.length === 1 ? '' : 's'}` : ''}</span></span>
                            <span className="block text-[12.5px] mt-0.5 truncate">{t.name}</span>
                            {t.failure && <span className="block text-[12px] text-bad truncate">Step {t.failure.stepIndex + 1}: {t.failure.stepSummary}</span>}
                            <span className="block text-[11.5px] text-muted">Requirement {t.requirementId}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            )}
          </Card>
          <div className="space-y-4">
            {selected && (
              <Card title={<span>Test evidence · <Mono>{selected.id}</Mono></span>} actions={<button className="text-[12.5px] text-accent" onClick={() => setParams({ run: r.runId })}>Close</button>}>
                <TestDetail test={selected} runId={r.runId} />
              </Card>
            )}
            <Card title="All evidence" actions={<Tabs label="Evidence type" value={kind} onChange={setKind} items={[{ value: 'all', label: 'All' }, { value: 'screenshot', label: 'Screenshots' }, { value: 'trace', label: 'Traces' }, { value: 'console', label: 'Console' }, { value: 'accessibility', label: 'A11y' }]} />}>
              {shown.length === 0 ? (
                <EmptyState title="No evidence of this type">Screenshots are captured on failure by default; change this under Settings → Evidence.</EmptyState>
              ) : (
                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
                  {shown.map(({ e, t }) => (
                    <div key={e.id} className="space-y-1">
                      {e.type === 'screenshot' ? (
                        <EvidenceThumb projectId={projectId} runId={r.runId} ev={e} onOpen={() => setViewing(e)} />
                      ) : (
                        <a href={api.fileUrl(projectId, r.runId, e.path)} target="_blank" rel="noreferrer" className="block rounded-lg border border-line bg-bg2 p-3 hover:border-accent/60 aspect-[16/10]">
                          <span className="text-[11px] uppercase tracking-wider text-accent">{e.type}</span>
                          <span className="block text-[12px] mt-1">{e.description}</span>
                          <span className="block text-[11px] text-muted font-mono mt-1 truncate">{e.path}</span>
                        </a>
                      )}
                      <p className="text-[11.5px] text-muted flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <StatusBadge size="sm" status={t.status} />
                        <Link className="font-mono whitespace-nowrap hover:text-accent" to={`/evidence?run=${r.runId}&test=${t.id}`}>{t.id}</Link>
                        <Link className="font-mono whitespace-nowrap hover:text-accent" to={`/requirements?req=${t.requirementId}`}>{t.requirementId}</Link>
                        <span className="ml-auto whitespace-nowrap" title={new Date(e.createdAt).toLocaleString()}>{new Date(e.createdAt).toLocaleTimeString()}</span>
                      </p>
                      {t.failure && e.type === 'screenshot' && <p className="text-[11.5px] text-bad truncate" title={t.failure.stepSummary}>Failed at step {t.failure.stepIndex + 1}: {t.failure.stepSummary}</p>}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}
      <ScreenshotViewer
        projectId={projectId}
        runId={runId}
        ev={viewing}
        onClose={() => setViewing(null)}
        items={shots.map(({ e }) => e)}
        onNavigate={setViewing}
        context={viewingTest && (
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge size="sm" status={viewingTest.status} />
            <Link className="font-mono text-accent hover:underline" to={`/evidence?run=${runId}&test=${viewingTest.id}`} onClick={() => setViewing(null)}>{viewingTest.id}</Link>
            <span>{viewingTest.name}</span>
            <span className="text-muted">· requirement <Link className="font-mono text-accent hover:underline" to={`/requirements?req=${viewingTest.requirementId}`}>{viewingTest.requirementId}</Link></span>
            {viewingTest.failure && <span className="basis-full text-bad">Failed at step {viewingTest.failure.stepIndex + 1}: <Mono>{viewingTest.failure.stepSummary}</Mono></span>}
          </span>
        )}
      />
      <Modal open={logOpen} onClose={() => setLogOpen(false)} wide title={`Run log · ${runId}`}>
        {log.loading ? <Spinner /> : log.error ? <ErrorNote error={{ message: 'The run log is missing or was deleted.' }} /> : <pre className="font-mono text-[11.5px] whitespace-pre-wrap max-h-[60vh] overflow-y-auto">{log.data}</pre>}
        <p className="text-[11.5px] text-muted mt-2">Secrets are redacted before logs are written.</p>
      </Modal>
    </div>
  );
}
