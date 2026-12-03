import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Image as ImageIcon, Info, RotateCcw } from 'lucide-react';
import { api, type Evidence, type TestResult } from '../lib/api';
import { duration } from '../lib/format';
import { useProject } from '../lib/project';
import { RunButton } from './RunButton';
import { Mono, Modal, StatusBadge, StatusIcon, cx } from './ui';

export function ScreenshotViewer({ projectId, runId, ev, onClose }: { projectId: string; runId: string; ev: Evidence | null; onClose: () => void }) {
  const [broken, setBroken] = useState(false);
  if (!ev) return null;
  return (
    <Modal open wide onClose={onClose} title={ev.description}>
      {broken ? (
        <p className="text-muted text-[13px] py-10 text-center">This screenshot is no longer available (it may have been removed by retention cleanup).</p>
      ) : (
        <img src={api.fileUrl(projectId, runId, ev.path)} alt={ev.description} onError={() => setBroken(true)} className="w-full rounded-lg border border-line" />
      )}
      <p className="text-[12px] text-muted mt-2">
        <Mono>{ev.path}</Mono> · captured {new Date(ev.createdAt).toLocaleString()} · run <Mono>{runId}</Mono> · test <Mono>{ev.testId}</Mono>
      </p>
      <p className="text-[12px] text-muted mt-1">A screenshot shows the page at that instant. It does not by itself prove what is stored on a server.</p>
    </Modal>
  );
}

export function EvidenceThumb({ projectId, runId, ev, onOpen }: { projectId: string; runId: string; ev: Evidence; onOpen: () => void }) {
  const [broken, setBroken] = useState(false);
  return (
    <button onClick={onOpen} className="group text-left rounded-lg border border-line bg-bg2 overflow-hidden hover:border-accent/60 w-full">
      {broken ? (
        <div className="aspect-[16/10] grid place-items-center text-muted text-[12px]"><ImageIcon className="size-5" aria-hidden /> missing</div>
      ) : (
        <img src={api.fileUrl(projectId, runId, ev.path)} alt="" loading="lazy" onError={() => setBroken(true)} className="aspect-[16/10] w-full object-cover object-top" />
      )}
      <span className="block px-2 py-1.5 text-[11.5px] text-muted truncate">{ev.description}</span>
    </button>
  );
}

/** Full explanation of one test result: steps, expected vs actual, evidence, reproduction and scope. */
export function TestDetail({ test, runId, showRequirementLink = true }: { test: TestResult; runId: string; showRequirementLink?: boolean }) {
  const { projectId, detail, isRunning } = useProject();
  const [open, setOpen] = useState<Evidence | null>(null);
  if (!projectId) return null;
  const req = detail?.hasConfig ? detail.requirements.find((r) => r.id === test.requirementId) : undefined;
  const shots = test.evidence.filter((e) => e.type === 'screenshot');
  const others = test.evidence.filter((e) => e.type !== 'screenshot');
  const failed = test.status === 'failed' || test.status === 'error';
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap"><StatusBadge status={test.status} /><Mono className="text-muted">{test.id}</Mono>{test.flaky && <span className="text-[12px] text-warn">flaky — passed after retry</span>}</div>
          <h3 className="text-[16px] font-semibold mt-1">{test.name}</h3>
          {showRequirementLink && (
            <p className="text-[12.5px] text-muted">Requirement <Link className="text-accent hover:underline font-mono" to={`/requirements?req=${test.requirementId}`}>{test.requirementId}</Link>{req ? ` · ${req.title}` : ''} · {duration(test.durationMs)}</p>
          )}
        </div>
        {failed && !isRunning && <RunButton size="sm" variant="secondary" label="Rerun this test" testIds={[test.id]} navigateTo={null} />}
      </div>
      {test.expected && <p className="text-[13px]"><span className="text-muted">Expected outcome: </span>{test.expected}</p>}
      {test.skipReason && <p className="text-[13px] text-warn">{test.status === 'skipped' ? 'Skipped' : 'Not run'}: {test.skipReason}</p>}

      {test.failure && (
        <div className="rounded-lg border border-bad/40 bg-bad/[0.07] p-3 space-y-2">
          <p className="text-[13px]"><span className="text-bad font-medium">Failed at step {test.failure.stepIndex + 1}</span> <Mono>{test.failure.stepSummary}</Mono></p>
          <p className="text-[13px]">{test.failure.message}</p>
          <dl className="grid grid-cols-[90px_minmax(0,1fr)] gap-x-3 gap-y-1 text-[12.5px]">
            <dt className="text-muted">Expected</dt><dd className="text-ok">{test.failure.expected ?? '—'}</dd>
            <dt className="text-muted">Actual</dt><dd className="text-bad">{test.failure.actual ?? '—'}</dd>
            <dt className="text-muted">Page URL</dt><dd className="font-mono break-all">{test.failure.url || '—'}</dd>
            <dt className="text-muted">Kind</dt><dd>{test.failure.kind}{test.failure.transient ? ' (transient)' : ''}</dd>
          </dl>
        </div>
      )}

      <div>
        <h4 className="text-[12px] uppercase tracking-wider text-muted mb-1.5">Execution sequence</h4>
        <ol className="rounded-lg border border-line divide-y divide-line">
          {test.steps.map((s) => (
            <li key={s.index} className={cx('flex items-start gap-2 px-3 py-1.5 text-[12.5px]', s.status === 'not-run' && 'opacity-55')}>
              <span className="w-5 text-right text-muted tabular-nums font-mono">{s.index + 1}</span>
              <StatusIcon status={s.status} className="mt-px" />
              <span className="flex-1 min-w-0">
                <span className="font-mono break-words">{s.summary}</span>
                {s.error && <span className="block text-bad">{s.error}</span>}
              </span>
              <span className="text-muted tabular-nums">{s.status === 'not-run' ? '—' : duration(s.durationMs)}</span>
            </li>
          ))}
        </ol>
      </div>

      {test.attempts.length > 1 && (
        <p className="text-[12.5px] text-muted">Attempts: {test.attempts.map((a) => `#${a.attempt} ${a.status}`).join(' → ')} (the original failure is preserved above each retry)</p>
      )}

      {shots.length > 0 && (
        <div>
          <h4 className="text-[12px] uppercase tracking-wider text-muted mb-1.5">Screenshots</h4>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">{shots.map((e) => <EvidenceThumb key={e.id} projectId={projectId} runId={runId} ev={e} onOpen={() => setOpen(e)} />)}</div>
        </div>
      )}

      {(test.console.length > 0 || test.network.length > 0) && (
        <div>
          <h4 className="text-[12px] uppercase tracking-wider text-muted mb-1.5">Browser console & network</h4>
          <pre className="rounded-lg border border-line bg-bg2 p-3 font-mono text-[11.5px] whitespace-pre-wrap max-h-48 overflow-y-auto">
            {[...test.console.map((c) => `[${c.type}] ${c.text}`), ...test.network.map((n) => `[network] ${n.method} ${n.url} ${n.status ?? n.failure ?? ''}`)].join('\n')}
          </pre>
          <p className="text-[11.5px] text-muted mt-1">Console errors are recorded but do not fail a test on their own.</p>
        </div>
      )}

      {test.accessibility && (
        <div>
          <h4 className="text-[12px] uppercase tracking-wider text-muted mb-1.5">Accessibility (axe-core) — {test.accessibility.violations.length} violation(s)</h4>
          {test.accessibility.violations.length === 0 ? <p className="text-[12.5px] text-muted">No automated violations found. This is not a full accessibility audit.</p> : (
            <ul className="text-[12.5px] space-y-1">{test.accessibility.violations.map((v) => <li key={v.id}><span className={v.impact === 'critical' || v.impact === 'serious' ? 'text-bad' : 'text-warn'}>{v.impact}</span> {v.help} <span className="text-muted">({v.nodes} node{v.nodes === 1 ? '' : 's'})</span></li>)}</ul>
          )}
        </div>
      )}

      {others.length > 0 && (
        <div>
          <h4 className="text-[12px] uppercase tracking-wider text-muted mb-1.5">Other evidence</h4>
          <ul className="text-[12.5px] space-y-1">
            {others.map((e) => (
              <li key={e.id} className="flex items-center gap-2">
                <span className="rounded border border-line px-1.5 text-[11px] text-muted">{e.type}</span>
                <a className="text-accent hover:underline inline-flex items-center gap-1" href={api.fileUrl(projectId, runId, e.path)} target="_blank" rel="noreferrer"><Download className="size-3" aria-hidden />{e.path}</a>
                <span className="text-muted">{e.description}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {test.reproduction.length > 0 && (
        <div>
          <h4 className="text-[12px] uppercase tracking-wider text-muted mb-1.5 flex items-center gap-1"><RotateCcw className="size-3" aria-hidden />Steps to reproduce</h4>
          <ol className="text-[12.5px] space-y-0.5 list-none">{test.reproduction.map((r, i) => <li key={i} className="font-mono">{r}</li>)}</ol>
        </div>
      )}

      <p className="text-[12px] text-muted flex gap-1.5 border-t border-line pt-3"><Info className="size-3.5 shrink-0 mt-0.5" aria-hidden /><span><strong className="text-fg font-medium">Scope:</strong> {test.scope}</span></p>
      <ScreenshotViewer projectId={projectId} runId={runId} ev={open} onClose={() => setOpen(null)} />
    </div>
  );
}
