import { useState } from 'react';
import { ArrowRight, FileCheck2, FlaskConical, FolderOpen, GitBranch, PlayCircle, Repeat, ScanSearch, ShieldCheck, Wrench } from 'lucide-react';
import { useProject } from '../lib/project';
import { Button, Field, inputCls, Modal } from '../components/ui';

const FLOW = [
  { Icon: FolderOpen, title: 'Connect', text: 'Pick a local project folder' },
  { Icon: FileCheck2, title: 'Define', text: 'Requirements linked to tests' },
  { Icon: PlayCircle, title: 'Verify', text: 'Real Chromium runs every step' },
  { Icon: ScanSearch, title: 'Inspect', text: 'Screenshots, logs, expected vs actual' },
  { Icon: Wrench, title: 'Fix', text: 'Kiro reads the evidence over MCP' },
  { Icon: Repeat, title: 'Verify again', text: 'Only a new passing run proves the fix' },
];

function PathForm({ onDone, autoFocus }: { onDone?: () => void; autoFocus?: boolean }) {
  const { addProject } = useProject();
  const [path, setPath] = useState('');
  const [busy, setBusy] = useState(false);
  const isGitHub = /^https:\/\/(www\.)?(github\.com|gitlab\.com|bitbucket\.org)\//i.test(path.trim());
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!path.trim()) return;
        setBusy(true);
        const ok = await addProject(path.trim());
        setBusy(false);
        if (ok) onDone?.();
      }}
    >
      <Field label="Project folder or repository link" hint="A local folder (C:\code\my-app, ~/code/my-app) or a public GitHub, GitLab or Bitbucket link (https://github.com/owner/repo, optionally with a branch). Links are shallow-cloned into KiroProof's own folder; KiroProof only reads projects you approve here.">
        {(id) => <input id={id} className={inputCls + ' font-mono text-[12.5px]'} value={path} onChange={(e) => setPath(e.target.value)} placeholder="/path/to/project  or  https://github.com/owner/repo" autoFocus={autoFocus} spellCheck={false} />}
      </Field>
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" loading={busy} disabled={!path.trim()} icon={isGitHub ? <GitBranch className="size-4" aria-hidden /> : <FolderOpen className="size-4" aria-hidden />}>{isGitHub ? 'Clone and open' : 'Open project'}</Button>
        {busy && isGitHub && <span className="text-[12.5px] text-muted">Cloning the repository… this can take a little while.</span>}
      </div>
    </form>
  );
}

export function AddProjectDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Open a project">
      <PathForm onDone={onClose} autoFocus />
    </Modal>
  );
}

export function Welcome() {
  const { state, addProject, selectProject } = useProject();
  const [busy, setBusy] = useState(false);
  const recent = state?.projects ?? [];
  return (
    <div className="min-h-full flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-4xl kp-in">
        <div className="flex items-center gap-2 text-accent mb-6">
          <ShieldCheck className="size-6" aria-hidden />
          <span className="font-semibold tracking-tight text-fg text-[15px]">KiroProof</span>
        </div>
        <h1 className="text-[32px] sm:text-[40px] font-semibold tracking-tight leading-[1.1]">
          Don’t trust generated code.<br />
          <span className="text-accent">Verify it.</span>
        </h1>
        <p className="text-muted text-[15px] mt-3 max-w-2xl">
          KiroProof runs your requirements as real browser tests against your running app and keeps the evidence — screenshots, logs, expected vs actual — so you and Kiro know what actually works.
        </p>

        <ol className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 mt-8" aria-label="How KiroProof works">
          {FLOW.map(({ Icon, title, text }, i) => (
            <li key={title} className="rounded-xl border border-line bg-card p-3">
              <div className="flex items-center gap-1.5 text-[12px] text-muted"><span className="font-mono">{i + 1}</span><Icon className="size-3.5 text-accent" aria-hidden /></div>
              <p className="font-medium text-[13px] mt-1.5">{title}</p>
              <p className="text-[12px] text-muted leading-snug">{text}</p>
            </li>
          ))}
        </ol>

        <div className="grid md:grid-cols-2 gap-4 mt-8">
          <section className="rounded-xl border border-line bg-card p-5" aria-labelledby="open-heading">
            <h2 id="open-heading" className="font-semibold mb-3">Open your project</h2>
            <PathForm />
            <p className="text-[12px] text-muted mt-4">
              Supported: a <code className="font-mono">kiroproof.config.json</code> in the project root, optionally importing Markdown requirements, Kiro spec <code className="font-mono">requirements.md</code> files, or JSON. No config yet? KiroProof will show what it would create and ask first.
            </p>
          </section>
          <section className="rounded-xl border border-line bg-card p-5 flex flex-col" aria-labelledby="example-heading">
            <h2 id="example-heading" className="font-semibold mb-1 flex items-center gap-2"><FlaskConical className="size-4 text-accent" aria-hidden />Try the example</h2>
            <p className="text-[13px] text-muted">
              The Student Assignment Dashboard ships with 10 requirements and 17 tests. Start it with <code className="font-mono text-fg">npm run example</code>, then open it here and run verification.
            </p>
            <div className="mt-auto pt-4">
              <Button
                variant="secondary"
                disabled={!state?.exampleProjectPath}
                loading={busy}
                icon={<ArrowRight className="size-4" aria-hidden />}
                onClick={async () => {
                  if (!state?.exampleProjectPath) return;
                  setBusy(true);
                  await addProject(state.exampleProjectPath);
                  setBusy(false);
                }}
              >
                Open example project
              </Button>
              {!state?.exampleProjectPath && <p className="text-[12px] text-muted mt-2">Example folder not found next to this installation.</p>}
            </div>
          </section>
        </div>

        {recent.length > 0 && (
          <section className="mt-6" aria-labelledby="recent-heading">
            <h2 id="recent-heading" className="text-[12px] uppercase tracking-wider text-muted mb-2">Recent projects</h2>
            <ul className="grid sm:grid-cols-2 gap-2">
              {recent.map((p) => (
                <li key={p.id}>
                  <button onClick={() => void selectProject(p.id)} className="w-full text-left rounded-lg border border-line bg-card px-3 py-2 hover:border-muted/50">
                    <span className="block text-[13px] font-medium">{p.name}</span>
                    <span className="block text-[11.5px] text-muted font-mono truncate">{p.path}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
