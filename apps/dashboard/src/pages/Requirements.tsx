import { useMemo, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { AlertTriangle, ArrowDownUp, FileInput, FileSearch, PlayCircle, Sparkles, Lightbulb, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { api, type ApiError, type ImportResult, type RequirementDTO, type SuggestedTest } from '../lib/api';
import { useProject } from '../lib/project';
import { useAsync } from '../lib/useAsync';
import { dateTime, requirementDisplayStatus } from '../lib/format';
import { RunButton } from '../components/RunButton';
import { Button, Card, CodeBlock, ConfirmDialog, cx, EmptyState, ErrorNote, Field, inputCls, Modal, selectCls, Mono, PageHeader, StatusBadge, StatusIcon, useToast } from '../components/ui';

const CATEGORIES = ['functional', 'navigation', 'persistence', 'validation', 'accessibility', 'error-handling', 'security'] as const;
const PRIORITIES = ['critical', 'high', 'medium', 'low'] as const;
const PRIORITY_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
const STATUS_RANK: Record<string, number> = { failed: 0, 'not-run': 1, untested: 2, partial: 3, verified: 4 };
type SortKey = 'id' | 'priority' | 'status';

function RequirementEditor({ open, onClose, initial }: { open: boolean; onClose: () => void; initial: RequirementDTO | null }) {
  const { projectId, reloadProject } = useProject();
  const toast = useToast();
  const [form, setForm] = useState(() => ({
    id: initial?.id ?? '',
    title: initial?.title ?? '',
    description: initial?.description ?? '',
    category: initial?.category ?? 'functional',
    priority: initial?.priority ?? 'medium',
    criteria: (initial?.acceptanceCriteria ?? []).join('\n'),
  }));
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initial ? `Edit ${initial.id}` : 'Add requirement'}
      footer={<>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="primary"
          loading={busy}
          onClick={async () => {
            if (!projectId) return;
            setBusy(true);
            setError(null);
            try {
              await api.upsertRequirement(projectId, {
                id: form.id.trim(),
                title: form.title.trim(),
                description: form.description.trim(),
                category: form.category,
                priority: form.priority,
                acceptanceCriteria: form.criteria.split('\n').map((s) => s.trim()).filter(Boolean),
              });
              toast.push({ tone: 'success', title: `${form.id} saved`, body: 'Written to truespec.config.json' });
              await reloadProject();
              onClose();
            } catch (e) {
              setError(e as ApiError);
            } finally {
              setBusy(false);
            }
          }}
        >
          Save to config
        </Button>
      </>}
    >
      <div className="space-y-3">
        <div className="grid grid-cols-[140px_minmax(0,1fr)] gap-3">
          <Field label="ID">{(id) => <input id={id} className={inputCls + ' font-mono'} value={form.id} onChange={set('id')} disabled={!!initial} placeholder="REQ-011" />}</Field>
          <Field label="Title">{(id) => <input id={id} className={inputCls} value={form.title} onChange={set('title')} />}</Field>
        </div>
        <Field label="Description">{(id) => <textarea id={id} className={inputCls + ' h-20 py-2'} value={form.description} onChange={set('description')} />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">{(id) => <select id={id} className={inputCls} value={form.category} onChange={set('category')}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>}</Field>
          <Field label="Priority">{(id) => <select id={id} className={inputCls} value={form.priority} onChange={set('priority')}>{PRIORITIES.map((c) => <option key={c}>{c}</option>)}</select>}</Field>
        </div>
        <Field label="Acceptance criteria" hint="One per line. Measurable statements work best.">{(id) => <textarea id={id} className={inputCls + ' h-24 py-2'} value={form.criteria} onChange={set('criteria')} />}</Field>
        <p className="text-[12px] text-muted">Saving edits <Mono>truespec.config.json</Mono> (validated before writing). Existing tests are kept.</p>
        <ErrorNote error={error} />
      </div>
    </Modal>
  );
}

function SuggestionsDialog({ req, onClose }: { req: RequirementDTO; onClose: () => void }) {
  const { projectId, reloadProject } = useProject();
  const toast = useToast();
  const [data, setData] = useState<{ suggestions: SuggestedTest[]; note: string } | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  if (!loaded && projectId) {
    setLoaded(true);
    api.suggestions(projectId, req.id).then(setData).catch((e) => setError(e as ApiError));
  }
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={`Suggested tests for ${req.id}`}
      footer={<>
        <Button onClick={onClose}>Discard</Button>
        <Button
          variant="primary"
          loading={busy}
          disabled={!data?.suggestions.length}
          onClick={async () => {
            if (!projectId || !data) return;
            setBusy(true);
            try {
              const r = await api.addTests(projectId, req.id, data.suggestions);
              toast.push({ tone: 'success', title: `Added ${r.added.join(', ')} as skipped`, body: 'Replace the TODO locators in truespec.config.json, then remove "skip".' });
              await reloadProject();
              onClose();
            } catch (e) {
              setError(e as ApiError);
            } finally {
              setBusy(false);
            }
          }}
        >
          Accept as skipped drafts
        </Button>
      </>}
    >
      <div className="space-y-3">
        <p className="text-[13px] text-muted">
          These are rule-based templates for a <strong className="text-fg">{req.category}</strong> requirement — no AI involved. They contain <Mono>TODO</Mono> placeholders and are added with <Mono>skip</Mono> so they are reported as skipped, never as passing, until you complete them.
        </p>
        <ErrorNote error={error} />
        {data?.suggestions.map((s) => (
          <div key={s.id} className="space-y-1">
            <p className="text-[13px]"><Mono className="text-accent">{s.id}</Mono> {s.name} <span className="text-muted">— {s.rationale}</span></p>
            <CodeBlock label="test definition" code={JSON.stringify({ id: s.id, name: s.name, steps: s.steps }, null, 2)} />
          </div>
        ))}
      </div>
    </Modal>
  );
}

function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { projectId, reloadProject } = useProject();
  const toast = useToast();
  const [path, setPath] = useState('');
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const candidates = useAsync(() => (open && projectId ? api.importCandidates(projectId) : Promise.resolve([])), [open, projectId]);
  const pick = async (p: string) => {
    if (!projectId) return;
    setPath(p);
    setPreview(null);
    setError(null);
    setBusy(true);
    try {
      setPreview(await api.importPreview(projectId, p));
    } catch (e) {
      setError(e as ApiError);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title="Import requirements"
      footer={<>
        <Button onClick={onClose}>Cancel</Button>
        {preview ? (
          <Button variant="primary" loading={busy} onClick={async () => {
            if (!projectId) return;
            setBusy(true);
            try {
              await api.importSource(projectId, path);
              toast.push({ tone: 'success', title: `Imported ${preview.requirements.length} requirement(s)`, body: `${path} added to requirementSources` });
              await reloadProject();
              onClose();
            } catch (e) {
              setError(e as ApiError);
            } finally {
              setBusy(false);
            }
          }}>Add as requirement source</Button>
        ) : (
          <Button variant="primary" loading={busy} disabled={!path.trim()} onClick={async () => {
            if (!projectId) return;
            setBusy(true);
            setError(null);
            try {
              setPreview(await api.importPreview(projectId, path.trim()));
            } catch (e) {
              setError(e as ApiError);
            } finally {
              setBusy(false);
            }
          }}>Preview</Button>
        )}
      </>}
    >
      <div className="space-y-3">
        {(candidates.data?.length ?? 0) > 0 && (
          <div>
            <p className="text-[12px] uppercase tracking-wider text-muted mb-1.5">Found in this project</p>
            <div className="flex flex-wrap gap-2">
              {candidates.data!.map((c) => (
                <button
                  key={c.path}
                  type="button"
                  disabled={c.imported}
                  onClick={() => pick(c.path)}
                  className={cx('inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12.5px] font-mono focus-visible:outline-2 focus-visible:outline-accent', c.imported ? 'border-line text-muted cursor-default' : path === c.path ? 'border-accent text-fg bg-accent/10' : 'border-line hover:border-accent text-fg')}
                >
                  <span className={cx('rounded px-1 py-px text-[10.5px] font-sans font-semibold', c.kind === 'kiro-spec' ? 'bg-accent/15 text-accent' : 'bg-line text-muted')}>{c.kind === 'kiro-spec' ? 'Kiro spec' : 'Markdown'}</span>
                  {c.path}
                  {c.imported && <span className="font-sans text-[11px]">· imported</span>}
                </button>
              ))}
            </div>
          </div>
        )}
        <Field label="File inside the project" hint="Supported: TrueSpec Markdown (## REQ-001: Title), Kiro spec requirements.md (### Requirement 1: Title), or JSON.">
          {(id) => <input id={id} className={inputCls + ' font-mono'} value={path} onChange={(e) => { setPath(e.target.value); setPreview(null); }} placeholder=".kiro/specs/my-feature/requirements.md" />}
        </Field>
        <ErrorNote error={error} />
        {preview && (
          <div className="rounded-lg border border-line">
            <p className="px-3 py-2 text-[12.5px] text-muted border-b border-line">Detected format: <Mono className="text-fg">{preview.format}</Mono> · {preview.requirements.length} requirement(s). Imported requirements have no tests until you add them.</p>
            <ul className="divide-y divide-line max-h-72 overflow-y-auto">
              {preview.requirements.map((r) => (
                <li key={r.id} className="px-3 py-2 text-[13px]"><Mono className="text-accent">{r.id}</Mono> {r.title} <span className="text-muted">· {r.category} · {r.source}</span>{r.acceptanceCriteria.length > 0 && <span className="text-muted"> · {r.acceptanceCriteria.length} criteria</span>}</li>
              ))}
            </ul>
            {preview.warnings.map((w) => <p key={w} className="px-3 py-1.5 text-[12px] text-warn">{w}</p>)}
          </div>
        )}
      </div>
    </Modal>
  );
}

function AiDraftButton({ req }: { req: RequirementDTO }) {
  const { projectId, reloadProject } = useProject();
  const toast = useToast();
  const status = useAsync(() => api.aiStatus(), []);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const configured = status.data?.configured ?? false;
  return (
    <span className="inline-flex flex-col">
      <Button
        icon={<Sparkles className="size-3.5" aria-hidden />}
        loading={busy}
        disabled={!configured || !projectId || req.acceptanceCriteria.length === 0}
        title={!configured ? 'Set GEMINI_API_KEY (free from Google AI Studio) or ANTHROPIC_API_KEY before starting truespec serve.' : req.acceptanceCriteria.length === 0 ? 'Add acceptance criteria first.' : `${status.data?.note} Model: ${status.data?.model}.`}
        onClick={async () => {
          if (!projectId) return;
          setBusy(true);
          try {
            const r = await api.aiTests(projectId, req.id);
            setNote(`${r.added.length} draft(s) added as skipped tests${r.rejected.length ? `; ${r.rejected.length} rejected by validation (${r.rejected.map((x) => x.reason).join('; ')})` : ''}. Review them before removing "skip".`);
            await reloadProject();
          } catch (e) {
            toast.push({ tone: 'error', title: 'AI drafting failed', body: (e as ApiError).message });
          } finally {
            setBusy(false);
          }
        }}
      >{status.data?.provider === 'gemini' ? 'Draft tests with Gemini' : 'Draft tests with Claude'}</Button>
      {note && <span className="text-[11.5px] text-muted mt-1 max-w-xs">{note}</span>}
      {configured && req.acceptanceCriteria.length === 0 && <span className="text-[11px] text-warn mt-1 max-w-xs">Add numbered acceptance criteria to this requirement first — drafts are written against them.</span>}
      {!configured && status.data && <span className="text-[11px] text-muted mt-1">Optional · needs GEMINI_API_KEY or ANTHROPIC_API_KEY</span>}
      {configured && status.data?.provider === 'gemini' && <span className="text-[11px] text-warn mt-1 max-w-xs">Free Gemini tier: Google may use what you send to improve its products. Don’t use it for confidential specs.</span>}
    </span>
  );
}

/** Testability is derived from stored facts only: ambiguity flags, linked tests and criteria coverage. */
function testability(req: RequirementDTO): { label: string; tone: 'ok' | 'warn' | 'bad'; why: string } {
  const untested = req.criteria.filter((c) => c.status === 'untested').length;
  if (req.ambiguities.length > 0) return { label: 'Needs clarification', tone: 'warn', why: 'Contains wording that cannot be measured; a test could pass without proving it.' };
  if (req.tests.length === 0) return { label: 'Testable, no tests yet', tone: 'warn', why: 'Nothing verifies this requirement, so it cannot be marked verified.' };
  if (req.tests.every((t) => t.skip)) return { label: 'Draft tests only', tone: 'warn', why: 'All linked tests are skipped drafts; finish one to verify this requirement.' };
  if (untested > 0) return { label: 'Partially covered', tone: 'warn', why: `${untested} of ${req.criteria.length} acceptance criteria have no test.` };
  return { label: 'Testable and covered', tone: 'ok', why: req.criteria.length ? 'Every acceptance criterion has at least one linked test.' : 'Has linked tests; no numbered acceptance criteria to trace.' };
}

function VerificationSummary({ req, latestRunId }: { req: RequirementDTO; latestRunId: string | null }) {
  const t = testability(req);
  const executed = req.tests.filter((x) => x.latestStatus !== 'not-run' && x.latestStatus !== 'skipped');
  const passed = executed.filter((x) => x.latestStatus === 'passed').length;
  const proven = req.criteria.filter((c) => c.status === 'verified').length;
  const tone = { ok: 'text-ok', warn: 'text-warn', bad: 'text-bad' }[t.tone];
  return (
    <dl className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[12.5px]">
      <div className="rounded-lg border border-line px-3 py-2"><dt className="text-muted">Latest verification</dt><dd className="mt-0.5"><StatusBadge size="sm" status={requirementDisplayStatus(req)} />{latestRunId && <Link className="block font-mono text-[11px] text-accent hover:underline mt-1 truncate" to={`/verification?run=${latestRunId}`}>{latestRunId}</Link>}</dd></div>
      <div className="rounded-lg border border-line px-3 py-2"><dt className="text-muted">Testability</dt><dd className={cx('font-medium mt-0.5', tone)}>{t.label}</dd><dd className="text-[11.5px] text-muted">{t.why}</dd></div>
      <div className="rounded-lg border border-line px-3 py-2"><dt className="text-muted">Linked tests</dt><dd className="font-medium mt-0.5 tabular-nums">{req.tests.length === 0 ? 'None' : `${passed} / ${req.tests.length} passed`}</dd><dd className="text-[11.5px] text-muted">{executed.length} executed in the latest run</dd></div>
      <div className="rounded-lg border border-line px-3 py-2"><dt className="text-muted">Acceptance criteria</dt><dd className="font-medium mt-0.5 tabular-nums">{req.criteria.length ? `${proven} / ${req.criteria.length} proven` : 'None declared'}</dd><dd className="text-[11.5px] text-muted">{req.criteria.length ? 'proven = covered by a passing test' : 'Add numbered criteria to trace them'}</dd></div>
    </dl>
  );
}

function RequirementDetail({ req, onClose }: { req: RequirementDTO; onClose: () => void }) {
  const { projectId, reloadProject, detail } = useProject();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const inConfig = req.origin !== 'imported';
  const latestRunId = detail?.hasConfig ? detail.latestRunId : null;
  return (
    <>
      <Modal open wide onClose={onClose} title={`${req.id} · ${req.title}`}>
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
            <StatusBadge status={requirementDisplayStatus(req)} />
            <span className="rounded-full border border-line px-2 py-0.5 text-muted">{req.category}</span>
            <span className="rounded-full border border-line px-2 py-0.5 text-muted">priority: {req.priority}</span>
            <span className="rounded-full border border-line px-2 py-0.5 text-muted">{req.origin === 'imported' ? 'imported (no tests in config)' : req.origin === 'config+imported' ? 'config + imported' : 'defined in config'}</span>
            <span className="text-muted">source <Mono>{req.source}</Mono></span>
          </div>
          {req.description && (
            <figure className="rounded-lg border border-line bg-bg2 px-4 py-3">
              <figcaption className="text-[11px] uppercase tracking-wider text-muted mb-1">Original requirement text · <Mono className="normal-case tracking-normal">{req.source}</Mono></figcaption>
              <blockquote className="text-[14px] leading-relaxed">{req.description}</blockquote>
            </figure>
          )}
          <VerificationSummary req={req} latestRunId={detail?.hasConfig ? detail.latestRunId : null} />
          {req.ambiguities.length > 0 && (
            <div className="rounded-lg border border-warn/40 bg-warn/10 p-3 space-y-1.5">
              <p className="flex items-center gap-1.5 font-medium text-warn text-[13px]"><AlertTriangle className="size-4" aria-hidden /> Not precise enough to verify</p>
              {req.ambiguities.map((a) => <p key={a.term} className="text-[12.5px]"><strong>“{a.term}”</strong> — {a.reason} <span className="text-muted">{a.suggestion}</span></p>)}
            </div>
          )}
          {req.criteria.length > 0 && (
            <div>
              <h3 className="text-[12px] uppercase tracking-wider text-muted mb-1.5">Acceptance criteria · evidence in the latest run</h3>
              <ol className="rounded-lg border border-line divide-y divide-line">
                {req.criteria.map((c) => (
                  <li key={c.number} className="flex items-start gap-3 px-3 py-2 text-[13px]">
                    <span className="font-mono text-muted w-5 shrink-0 pt-px">{c.number}.</span>
                    <span className="flex-1 min-w-0">{c.text}{c.testIds.length > 0 && <span className="block font-mono text-[11.5px] text-muted mt-0.5">{c.testIds.join(', ')}</span>}</span>
                    <StatusBadge size="sm" status={c.status} label={c.status === 'untested' ? 'No test' : undefined} />
                  </li>
                ))}
              </ol>
              {req.criteria.some((c) => c.status === 'untested') && <p className="mt-1.5 text-[12px] text-muted">Criteria marked “No test” have no test declaring <Mono>{'"criteria": [n]'}</Mono>, so nothing proves them yet.</p>}
            </div>
          )}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <h3 className="text-[12px] uppercase tracking-wider text-muted">Tests ({req.tests.length})</h3>
              {req.tests.length > 0 && <RunButton size="sm" variant="secondary" label="Run these tests" testIds={req.tests.map((t) => t.id)} />}
            </div>
            {req.tests.length === 0 ? (
              <p className="text-[13px] text-muted">No tests verify this requirement yet. Generate suggestions or add tests in <Mono>truespec.config.json</Mono>.</p>
            ) : (
              <ul className="space-y-2">
                {req.tests.map((t) => (
                  <li key={t.id} className="rounded-lg border border-line">
                    <details>
                      <summary className="px-3 py-2 flex items-center gap-2 cursor-pointer text-[13px]">
                        <StatusIcon status={t.skip ? 'skipped' : t.latestStatus} />
                        <Mono>{t.id}</Mono> {t.name}
                        <span className="ml-auto text-muted text-[12px]">{t.steps.length} steps</span>
                      </summary>
                      <div className="px-3 pb-3 text-[12.5px] space-y-1">
                        {latestRunId && t.latestStatus !== 'not-run' && (
                          <p className="flex flex-wrap gap-3 pb-1">
                            <Link className="text-accent hover:underline inline-flex items-center gap-1" to={`/verification?run=${latestRunId}&test=${t.id}`}><PlayCircle className="size-3.5" aria-hidden />Result in latest run</Link>
                            <Link className="text-accent hover:underline inline-flex items-center gap-1" to={`/evidence?run=${latestRunId}&test=${t.id}`}><FileSearch className="size-3.5" aria-hidden />Evidence</Link>
                          </p>
                        )}
                        {t.criteria && t.criteria.length > 0 && <p><span className="text-muted">Covers criteria:</span> {t.criteria.map((n) => `#${n}`).join(', ')}</p>}
                        {t.expected && <p><span className="text-muted">Expected:</span> {t.expected}</p>}
                        {typeof t.skip === 'string' && <p className="text-warn">Skipped: {t.skip}</p>}
                        <ol className="list-decimal pl-5 font-mono text-[12px] text-muted space-y-0.5">
                          {t.steps.map((s, i) => <li key={i}>{s.action} {'target' in s && s.target ? JSON.stringify(s.target) : 'path' in s && s.path ? s.path : ''}{'value' in s && typeof s.value === 'string' ? ` = "${s.value}"` : ''}{'text' in s ? ` "${s.text}"` : ''}</li>)}
                        </ol>
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3 className="text-[12px] uppercase tracking-wider text-muted mb-1.5">Verification history</h3>
            {req.history.length === 0 ? <p className="text-[13px] text-muted">No runs yet.</p> : (
              <ol className="flex flex-wrap gap-1.5" aria-label="Status in recent runs, newest first">
                {req.history.map((h) => (
                  <li key={h.runId}><Link to={`/verification?run=${h.runId}`} title={`${h.runId} · ${dateTime(h.startedAt)}`} className="inline-flex items-center gap-1 rounded-md border border-line px-1.5 py-1 hover:border-muted/60"><StatusIcon status={h.status ?? 'not-run'} /><span className="text-[11px] text-muted font-mono">{h.runId.slice(13, 19)}</span></Link></li>
                ))}
              </ol>
            )}
          </div>
          <div className="flex flex-wrap gap-2 pt-2 border-t border-line">
            <Button icon={<Pencil className="size-3.5" aria-hidden />} onClick={() => setEditing(true)}>Edit</Button>
            <Button icon={<Lightbulb className="size-3.5" aria-hidden />} onClick={() => setSuggesting(true)}>Generate suggested tests</Button>
            <AiDraftButton req={req} />
            {inConfig && <Button variant="danger" icon={<Trash2 className="size-3.5" aria-hidden />} onClick={() => setDeleting(true)}>Delete</Button>}
          </div>
        </div>
      </Modal>
      {editing && <RequirementEditor open onClose={() => setEditing(false)} initial={req} />}
      {suggesting && <SuggestionsDialog req={req} onClose={() => setSuggesting(false)} />}
      <ConfirmDialog
        open={deleting}
        title={`Delete ${req.id}?`}
        body={<>This removes the requirement <strong>and its {req.tests.length} test(s)</strong> from <Mono>truespec.config.json</Mono>{detail?.hasConfig && req.origin === 'config+imported' ? '. It will still appear as an imported requirement from its source file.' : '.'} Past run reports are not changed.</>}
        confirmLabel="Delete requirement"
        busy={busy}
        onClose={() => setDeleting(false)}
        onConfirm={async () => {
          if (!projectId) return;
          setBusy(true);
          try {
            await api.deleteRequirement(projectId, req.id);
            toast.push({ tone: 'success', title: `${req.id} deleted` });
            await reloadProject();
            onClose();
          } catch (e) {
            toast.push({ tone: 'error', title: (e as ApiError).message });
          } finally {
            setBusy(false);
            setDeleting(false);
          }
        }}
      />
    </>
  );
}

export function Requirements() {
  const { detail } = useProject();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [status, setStatus] = useState(() => params.get('status') ?? '');
  const [sort, setSort] = useState<SortKey>('id');
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const reqs = detail?.hasConfig ? detail.requirements : [];
  const rows = useMemo(() => {
    const needle = q.toLowerCase();
    const list = reqs.filter((r) =>
      (!needle || `${r.id} ${r.title} ${r.description}`.toLowerCase().includes(needle)) && (!cat || r.category === cat) && (!status || requirementDisplayStatus(r) === status));
    const cmp: Record<SortKey, (a: RequirementDTO, b: RequirementDTO) => number> = {
      id: (a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }),
      priority: (a, b) => (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9),
      status: (a, b) => (STATUS_RANK[requirementDisplayStatus(a)] ?? 9) - (STATUS_RANK[requirementDisplayStatus(b)] ?? 9),
    };
    return [...list].sort(cmp[sort]);
  }, [reqs, q, cat, status, sort]);
  if (!detail?.hasConfig) return null;
  const selected = reqs.find((r) => r.id === params.get('req')) ?? null;
  const withTests = reqs.filter((r) => r.tests.length > 0).length;

  return (
    <div className="space-y-4 kp-in">
      <PageHeader
        title="Requirements"
        description={`${reqs.length} requirements · ${withTests} with tests · ${reqs.length - withTests} without tests`}
        actions={<>
          <Button icon={<FileInput className="size-4" aria-hidden />} onClick={() => setImporting(true)}>Import</Button>
          <Button variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>Add requirement</Button>
        </>}
      />
      {detail.importWarnings.map((w) => <p key={w} className="text-[12.5px] text-warn flex items-center gap-1.5"><AlertTriangle className="size-3.5" aria-hidden />{w}</p>)}
      <Card padded={false}>
        <div className="flex flex-wrap gap-2 p-3 border-b border-line">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="size-4 text-muted absolute left-2.5 top-2.5" aria-hidden />
            <input aria-label="Search requirements" className={inputCls + ' pl-8'} placeholder="Search ID, title or description" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select aria-label="Filter by category" className={selectCls} value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="">All categories</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
          <select aria-label="Filter by status" className={selectCls} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option><option value="verified">Verified</option><option value="partial">Partially verified</option><option value="failed">Failed</option><option value="not-run">Not run</option><option value="untested">No tests</option>
          </select>
          <label className="inline-flex items-center gap-1.5 text-[12.5px] text-muted">
            <ArrowDownUp className="size-3.5" aria-hidden />
            <span className="sr-only">Sort by</span>
            <select aria-label="Sort by" className={selectCls} value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
              <option value="id">ID</option><option value="priority">Priority</option><option value="status">Status (failing first)</option>
            </select>
          </label>
        </div>
        {rows.length === 0 ? (
          <EmptyState title={reqs.length ? 'No requirements match' : 'No requirements yet'} action={!reqs.length && <Button variant="primary" onClick={() => setAdding(true)}>Add requirement</Button>}>
            {reqs.length ? 'Clear the search or filters.' : 'Add one here or import a Markdown / Kiro spec file.'}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="text-left text-[12px] text-muted">
                <tr className="border-b border-line">
                  <th scope="col" className="px-4 py-2 font-medium">ID</th>
                  <th scope="col" className="px-2 py-2 font-medium">Requirement</th>
                  <th scope="col" className="px-2 py-2 font-medium hidden md:table-cell">Category</th>
                  <th scope="col" className="px-2 py-2 font-medium hidden sm:table-cell">Priority</th>
                  <th scope="col" className="px-2 py-2 font-medium">Status</th>
                  <th scope="col" className="px-2 py-2 font-medium hidden xl:table-cell">Criteria proven</th>
                  <th scope="col" className="px-4 py-2 font-medium hidden lg:table-cell">Tests</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-line last:border-0 hover:bg-card2 cursor-pointer" onClick={() => setParams({ req: r.id })}>
                    <td className="px-4 py-2.5"><button className="font-mono text-[12.5px] text-accent hover:underline" onClick={(e) => { e.stopPropagation(); setParams({ req: r.id }); }}>{r.id}</button></td>
                    <td className="px-2 py-2.5">
                      <span className="font-medium">{r.title}</span>
                      {r.ambiguities.length > 0 && <span className="ml-2 inline-flex items-center gap-1 text-[11.5px] text-warn"><AlertTriangle className="size-3" aria-hidden />ambiguous</span>}
                      {r.origin === 'imported' && <span className="ml-2 text-[11.5px] text-muted">imported</span>}
                    </td>
                    <td className="px-2 py-2.5 text-muted hidden md:table-cell">{r.category}</td>
                    <td className={cx('px-2 py-2.5 hidden sm:table-cell', r.priority === 'critical' ? 'text-bad' : r.priority === 'high' ? 'text-warn' : 'text-muted')}>{r.priority}</td>
                    <td className="px-2 py-2.5"><StatusBadge size="sm" status={requirementDisplayStatus(r)} /></td>
                    <td className="px-2 py-2.5 hidden xl:table-cell font-mono text-[12px]">{r.criteria.length ? <span className={r.criteria.every((c) => c.status === 'verified') ? 'text-ok' : 'text-muted'}>{r.criteria.filter((c) => c.status === 'verified').length}/{r.criteria.length}</span> : <span className="text-muted">—</span>}</td>
                    <td className="px-4 py-2.5 hidden lg:table-cell font-mono text-[12px] text-muted">{r.tests.map((t) => t.id).join(', ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {selected && <RequirementDetail key={selected.id} req={selected} onClose={() => setParams({})} />}
      {adding && <RequirementEditor open onClose={() => setAdding(false)} initial={null} />}
      {importing && <ImportDialog open onClose={() => setImporting(false)} />}
    </div>
  );
}
