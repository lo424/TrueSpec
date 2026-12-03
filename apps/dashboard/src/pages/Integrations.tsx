import { Activity, Bot, CheckCircle2, CircleDashed, Wrench } from 'lucide-react';
import { api } from '../lib/api';
import { useProject } from '../lib/project';
import { useAsync } from '../lib/useAsync';
import { relTime } from '../lib/format';
import { Card, CodeBlock, ErrorNote, Mono, PageHeader, Spinner, StatusIcon } from '../components/ui';

const LOOP = [
  'Kiro calls run_verification — KiroProof runs the real tests in Chromium.',
  'Kiro calls get_failure_evidence — it receives the failed step, expected vs actual, reproduction steps and the screenshot.',
  'Kiro reads your source code and makes a fix (KiroProof never edits code).',
  'Kiro calls record_repair_attempt describing the change.',
  'Kiro calls run_verification again. Only a passing run marks the repair verified.',
];

export function Integrations() {
  const { projectId, detail } = useProject();
  const info = useAsync(() => api.integrations(projectId ?? undefined), [projectId]);
  if (info.loading && !info.data) return <Spinner />;
  if (info.error) return <ErrorNote error={info.error} onRetry={info.reload} />;
  const d = info.data!;
  const last = d.activity[0];
  return (
    <div className="space-y-5 kp-in">
      <PageHeader title="Integrations" description="Connect Kiro to KiroProof through the Model Context Protocol (MCP)." />

      <div className="grid md:grid-cols-3 gap-3">
        <div className="rounded-xl border border-line bg-card p-4">
          <p className="text-[12px] text-muted">MCP server build</p>
          <p className="mt-1 flex items-center gap-1.5 font-medium">{d.cliBuilt ? <><CheckCircle2 className="size-4 text-ok" aria-hidden />Built</> : <><CircleDashed className="size-4 text-warn" aria-hidden />Not built — run npm run build</>}</p>
        </div>
        <div className="rounded-xl border border-line bg-card p-4">
          <p className="text-[12px] text-muted">Kiro workspace config</p>
          <p className="mt-1 flex items-center gap-1.5 font-medium">{d.kiro?.configured ? <><CheckCircle2 className="size-4 text-ok" aria-hidden />Found in {d.kiro.file}</> : <><CircleDashed className="size-4 text-muted" aria-hidden />Not found in this project</>}</p>
          <p className="text-[11.5px] text-muted mt-1">Detected by reading the file only — this does not mean Kiro is running.</p>
        </div>
        <div className="rounded-xl border border-line bg-card p-4">
          <p className="text-[12px] text-muted">Last MCP tool call</p>
          <p className="mt-1 flex items-center gap-1.5 font-medium">{last ? <><Activity className="size-4 text-accent" aria-hidden /><Mono>{last.tool}</Mono> {relTime(last.at)}</> : <><CircleDashed className="size-4 text-muted" aria-hidden />None recorded yet</>}</p>
          <p className="text-[11.5px] text-muted mt-1">Recorded by the MCP server when a tool actually runs.</p>
        </div>
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-5 items-start">
        <div className="space-y-5">
          <Card title="1 · Add KiroProof to Kiro">
            <p className="text-[13px] text-muted mb-3">
              Create <Mono className="text-fg">.kiro/settings/mcp.json</Mono> in your project (workspace scope) or <Mono className="text-fg">~/.kiro/settings/mcp.json</Mono> (all workspaces) with:
            </p>
            {d.snippet ? <CodeBlock label="mcp.json" code={JSON.stringify(d.snippet, null, 2)} /> : <p className="text-[13px] text-warn">Start the dashboard with “kiroproof serve” to generate a snippet with absolute paths.</p>}
            <p className="text-[12px] text-muted mt-2">
              Paths are absolute so they work regardless of the directory Kiro starts the server in. <Mono>autoApprove</Mono> lists only read-only tools; Kiro will ask before <Mono>run_verification</Mono> and <Mono>record_repair_attempt</Mono>.
            </p>
          </Card>
          <Card title="2 · Check the server starts">
            <p className="text-[13px] text-muted mb-3">Run this in a terminal. It should print “KiroProof MCP server … ready on stdio” to stderr and wait. Press Ctrl+C to stop.</p>
            <CodeBlock label="terminal" code={d.launchCommand} />
          </Card>
          <Card title="3 · Ask Kiro">
            <CodeBlock label="prompt" code={`Use KiroProof to verify ${detail?.project.name ?? 'this project'}. For every failing test, get the failure evidence, find the cause in the code and fix it. Record each repair with record_repair_attempt, then run verification again and report the real result.`} />
          </Card>
          <Card title="Troubleshooting">
            <ul className="text-[13px] space-y-2 list-disc pl-5">
              <li>Server not listed in Kiro: open the MCP panel and check the server log; a wrong path shows “Cannot find module”. Use the absolute paths above.</li>
              <li><Mono>PROJECT_NOT_APPROVED</Mono>: the tool only accesses folders passed with <Mono>--project</Mono> or opened in this dashboard.</li>
              <li><Mono>APP_UNREACHABLE</Mono>: start your app first; KiroProof tests the running application.</li>
              <li><Mono>BROWSER_MISSING</Mono>: run <Mono>npx playwright install chromium</Mono>.</li>
              <li>Nothing on stdout: correct — stdout is reserved for the MCP protocol; logs go to stderr.</li>
            </ul>
          </Card>
        </div>
        <div className="space-y-5">
          <Card title={<span className="flex items-center gap-1.5"><Bot className="size-4 text-accent" aria-hidden />How Kiro uses KiroProof</span>}>
            <ol className="space-y-2.5">
              {LOOP.map((s, i) => <li key={i} className="flex gap-2.5 text-[13px]"><span className="size-5 rounded-full bg-accent/15 text-accent text-[11px] grid place-items-center shrink-0 font-semibold">{i + 1}</span>{s}</li>)}
            </ol>
          </Card>
          <Card title={<span className="flex items-center gap-1.5"><Wrench className="size-4" aria-hidden />Available MCP tools</span>} padded={false}>
            <ul className="divide-y divide-line">{d.tools.map((t) => <li key={t.name} className="px-4 py-2.5"><Mono className="text-accent">{t.name}</Mono><p className="text-[12.5px] text-muted">{t.description}</p></li>)}</ul>
          </Card>
          <Card title="Recent MCP activity" padded={false}>
            {d.activity.length === 0 ? <p className="px-4 py-4 text-[13px] text-muted">No tool calls recorded on this machine yet.</p> : (
              <ul className="divide-y divide-line max-h-72 overflow-y-auto">
                {d.activity.map((a, i) => <li key={i} className="px-4 py-2 text-[12.5px] flex items-center gap-2"><StatusIcon status={a.ok ? 'passed' : 'error'} /><Mono>{a.tool}</Mono><span className="ml-auto text-muted">{relTime(a.at)}</span></li>)}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
