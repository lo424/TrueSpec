import { useState } from 'react';
import { FilePlus2 } from 'lucide-react';
import { api, type ApiError } from '../lib/api';
import { useProject } from '../lib/project';
import { Button, Card, CodeBlock, ErrorNote, Field, inputCls, PageHeader, useToast } from '../components/ui';

/** Shown when the selected folder has no kiroproof.config.json. Nothing is written until the user confirms. */
export function SetupProject() {
  const { detail, projectId, reloadProject, reloadState } = useProject();
  const toast = useToast();
  const [name, setName] = useState(detail?.project.name ?? '');
  const [baseURL, setBaseURL] = useState('http://localhost:3000');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  if (!detail || detail.hasConfig || !projectId) return null;
  const plan = detail.initPlan;
  const preview = { ...plan.config, name: name || detail.project.name, baseURL };
  return (
    <div className="max-w-3xl">
      <PageHeader title="Set up verification" description={<>No <code className="font-mono">kiroproof.config.json</code> was found in <code className="font-mono">{detail.project.path}</code>.</>} />
      <Card title="Create a starter configuration">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Project name">{(id) => <input id={id} className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <Field label="Base URL of your running app" hint="Where your dev server listens.">{(id) => <input id={id} className={inputCls + ' font-mono'} value={baseURL} onChange={(e) => setBaseURL(e.target.value)} />}</Field>
        </div>
        <p className="text-[13px] mt-5 mb-2 font-medium">KiroProof will create these files — nothing else in your project changes:</p>
        <ul className="text-[13px] space-y-1 mb-4">
          {plan.files.map((f) => (
            <li key={f.path} className="flex gap-2"><code className="font-mono text-accent">{f.path}</code><span className="text-muted">— {f.description}{f.exists ? ' (already exists, left unchanged)' : ''}</span></li>
          ))}
        </ul>
        <CodeBlock label="kiroproof.config.json (preview)" code={JSON.stringify(preview, null, 2)} />
        <div className="mt-4 space-y-3">
          <ErrorNote error={error} />
          <Button
            variant="primary"
            loading={busy}
            icon={<FilePlus2 className="size-4" aria-hidden />}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await api.init(projectId, { name: name || detail.project.name, baseURL });
                toast.push({ tone: 'success', title: 'Configuration created', body: 'Edit requirements next, then run verification.' });
                await reloadState();
                await reloadProject();
              } catch (e) {
                setError(e as ApiError);
              } finally {
                setBusy(false);
              }
            }}
          >
            Create these files
          </Button>
        </div>
      </Card>
    </div>
  );
}
