import { useState } from 'react';
import { FolderMinus, Save, Trash2 } from 'lucide-react';
import { api, type ApiError, type ProjectConfigDTO } from '../lib/api';
import { useProject } from '../lib/project';
import { Button, Card, ConfirmDialog, ErrorNote, Field, inputCls, Mono, PageHeader, Tabs, useToast } from '../components/ui';

function ProjectSettings({ config }: { config: ProjectConfigDTO }) {
  const { projectId, reloadProject } = useProject();
  const toast = useToast();
  const [f, setF] = useState({
    name: config.name,
    baseURL: config.baseURL,
    headless: config.browser.headless,
    width: config.browser.viewport.width,
    height: config.browser.viewport.height,
    step: config.timeouts.step,
    test: config.timeouts.test,
    navigation: config.timeouts.navigation,
    screenshots: config.evidence.screenshots,
    trace: config.evidence.trace,
    retainRuns: config.evidence.retainRuns,
    retries: config.retries,
  });
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const num = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: Number(e.target.value) }));
  const str = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <form
      className="space-y-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!projectId) return;
        setBusy(true);
        setError(null);
        try {
          await api.saveSettings(projectId, {
            name: f.name,
            baseURL: f.baseURL,
            browser: { headless: f.headless, viewport: { width: f.width, height: f.height } },
            timeouts: { step: f.step, test: f.test, navigation: f.navigation },
            evidence: { screenshots: f.screenshots, trace: f.trace, retainRuns: f.retainRuns },
            retries: f.retries,
          });
          toast.push({ tone: 'success', title: 'Settings saved', body: 'Written to kiroproof.config.json' });
          await reloadProject();
        } catch (err) {
          setError(err as ApiError);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Card title="Project">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Name">{(id) => <input id={id} className={inputCls} value={f.name} onChange={str('name')} />}</Field>
          <Field label="Base URL" hint="Your running app. Navigation is restricted to this origin.">{(id) => <input id={id} className={inputCls + ' font-mono'} value={f.baseURL} onChange={str('baseURL')} />}</Field>
        </div>
      </Card>
      <Card title="Browser">
        <div className="grid sm:grid-cols-3 gap-4">
          <Field label="Engine" hint="Chromium is the only engine tested in this release.">{(id) => <input id={id} className={inputCls} value="Chromium" disabled />}</Field>
          <Field label="Viewport width">{(id) => <input id={id} type="number" className={inputCls} value={f.width} onChange={num('width')} />}</Field>
          <Field label="Viewport height">{(id) => <input id={id} type="number" className={inputCls} value={f.height} onChange={num('height')} />}</Field>
        </div>
        <label className="flex items-center gap-2 mt-4 text-[13px]"><input type="checkbox" checked={!f.headless} onChange={(e) => setF((x) => ({ ...x, headless: !e.target.checked }))} className="accent-[var(--kp-accent)]" /> Show the browser window while testing (headed)</label>
      </Card>
      <Card title="Timeouts (ms)">
        <div className="grid sm:grid-cols-3 gap-4">
          <Field label="Per step" hint="Waiting for elements / assertions.">{(id) => <input id={id} type="number" className={inputCls} value={f.step} onChange={num('step')} />}</Field>
          <Field label="Per test">{(id) => <input id={id} type="number" className={inputCls} value={f.test} onChange={num('test')} />}</Field>
          <Field label="Navigation">{(id) => <input id={id} type="number" className={inputCls} value={f.navigation} onChange={num('navigation')} />}</Field>
        </div>
        <div className="mt-4 max-w-xs">
          <Field label="Retries for transient failures" hint="0–3. Only network/browser errors are retried; every attempt is reported.">{(id) => <input id={id} type="number" min={0} max={3} className={inputCls} value={f.retries} onChange={num('retries')} />}</Field>
        </div>
      </Card>
      <Card title="Evidence">
        <div className="grid sm:grid-cols-3 gap-4">
          <Field label="Screenshots">{(id) => <select id={id} className={inputCls} value={f.screenshots} onChange={str('screenshots')}><option value="on-failure">On failure</option><option value="always">Always (also after passing tests)</option><option value="off">Off</option></select>}</Field>
          <Field label="Playwright traces" hint="Traces are skipped for tests that type secrets.">{(id) => <select id={id} className={inputCls} value={f.trace} onChange={str('trace')}><option value="on-failure">On failure</option><option value="always">Always</option><option value="off">Off</option></select>}</Field>
          <Field label="Runs to keep" hint="Older runs are deleted after each run.">{(id) => <input id={id} type="number" min={1} className={inputCls} value={f.retainRuns} onChange={num('retainRuns')} />}</Field>
        </div>
      </Card>
      <ErrorNote error={error} />
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" loading={busy} icon={<Save className="size-4" aria-hidden />}>Save to kiroproof.config.json</Button>
        <span className="text-[12px] text-muted">Changes are validated before the file is written.</span>
      </div>
    </form>
  );
}

export function SettingsPage() {
  const { detail, state, projectId, reloadState, reloadProject, runs } = useProject();
  const toast = useToast();
  const [confirm, setConfirm] = useState<'retention' | 'forget' | null>(null);
  const [keep, setKeep] = useState(10);
  const [busy, setBusy] = useState(false);
  if (!detail?.hasConfig || !state || !projectId) return null;
  const theme = state.preferences.theme;
  return (
    <div className="space-y-5 kp-in max-w-4xl">
      <PageHeader title="Settings" description={<>Project settings live in <Mono>kiroproof.config.json</Mono>; preferences live in <Mono>{state.home}</Mono>.</>} />
      {detail.config ? <ProjectSettings key={detail.configHash} config={detail.config} /> : <ErrorNote error={{ message: 'Fix the configuration file to edit project settings.', hint: detail.issues.map((i) => `${i.path}: ${i.message}`).join('\n') }} />}

      <Card title="Appearance">
        <Tabs label="Theme" value={theme} onChange={async (v) => { await api.setPreferences({ theme: v }); await reloadState(); }} items={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'System' }]} />
      </Card>

      <Card title="Local storage">
        <dl className="grid grid-cols-[160px_minmax(0,1fr)] gap-y-2 text-[13px]">
          <dt className="text-muted">Project folder</dt><dd className="font-mono text-[12.5px] break-all">{detail.project.path}</dd>
          <dt className="text-muted">Run evidence</dt><dd className="font-mono text-[12.5px] break-all">{detail.project.path}/.kiroproof/runs ({runs.length} run{runs.length === 1 ? '' : 's'})</dd>
          <dt className="text-muted">App state</dt><dd className="font-mono text-[12.5px] break-all">{state.home}</dd>
        </dl>
        <div className="flex flex-wrap items-end gap-3 mt-5 pt-4 border-t border-line">
          <Field label="Keep newest runs">{(id) => <input id={id} type="number" min={1} className={inputCls + ' w-28'} value={keep} onChange={(e) => setKeep(Math.max(1, Number(e.target.value)))} />}</Field>
          <Button variant="danger" icon={<Trash2 className="size-4" aria-hidden />} disabled={runs.length <= keep} onClick={() => setConfirm('retention')}>Delete older runs</Button>
          <Button variant="ghost" icon={<FolderMinus className="size-4" aria-hidden />} onClick={() => setConfirm('forget')}>Remove project from KiroProof</Button>
        </div>
      </Card>

      <Card title="About">
        <dl className="grid grid-cols-[160px_minmax(0,1fr)] gap-y-2 text-[13px]">
          <dt className="text-muted">Version</dt><dd className="font-mono">{state.version}</dd>
          <dt className="text-muted">License</dt><dd>MIT — open source</dd>
          <dt className="text-muted">Browser engine</dt><dd>Playwright Chromium</dd>
          <dt className="text-muted">Network</dt><dd>Dashboard bound to 127.0.0.1. No telemetry, no account, no cloud.</dd>
        </dl>
      </Card>

      <ConfirmDialog
        open={confirm === 'retention'}
        title="Delete older runs?"
        body={<>All but the newest {keep} runs ({runs.length - keep} run{runs.length - keep === 1 ? '' : 's'}) and their screenshots, traces and logs will be permanently deleted.</>}
        confirmLabel="Delete runs"
        busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          setBusy(true);
          try {
            const r = await api.retention(projectId, keep);
            toast.push({ tone: 'success', title: `Deleted ${r.deleted.length} run(s)` });
            await reloadProject();
          } catch (e) {
            toast.push({ tone: 'error', title: (e as ApiError).message });
          } finally {
            setBusy(false);
            setConfirm(null);
          }
        }}
      />
      <ConfirmDialog
        open={confirm === 'forget'}
        title="Remove project from KiroProof?"
        body="KiroProof forgets this folder and stops allowing access to it. Your files, configuration and run evidence stay on disk."
        confirmLabel="Remove"
        busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          setBusy(true);
          try {
            await api.removeProject(projectId);
            await reloadState();
          } finally {
            setBusy(false);
            setConfirm(null);
          }
        }}
      />
    </div>
  );
}
