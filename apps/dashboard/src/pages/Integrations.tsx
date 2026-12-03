import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Activity, AlertTriangle, Bot, CheckCircle2, CircleDashed, Wrench } from 'lucide-react';
import { api } from '../lib/api';
import { useProject } from '../lib/project';
import { useAsync } from '../lib/useAsync';
import { relTime } from '../lib/format';
import { Card, CodeBlock, ErrorNote, Mono, PageHeader, Spinner, StatusBadge, StatusIcon } from '../components/ui';

const LOOP = [
  'Kiro calls run_verification — KiroProof runs the real tests in Chromium.',
  'Kiro calls get_failure_evidence — it receives the failed step, expected vs actual, reproduction steps and the screenshot.',
  'Kiro reads your source code and makes a fix (KiroProof never edits code).',
  'Kiro calls record_repair_attempt describing the change.',
  'Kiro calls run_verification again. Only a passing run marks the repair verified.',
];

function StatusTile({ label, ok, warn, value, note }: { label: string; ok: boolean; warn?: boolean; value: ReactNode; note: ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-card p-4 transition-colors hover:border-muted/40">
      <p className="text-[12px] text-muted">{label}</p>
      <p className="mt-1 flex items-start gap-1.5 font-medium text-[13.5px]">
        {ok ? <CheckCircle2 className="size-4 text-ok shrink-0 mt-0.5" aria-hidden /> : warn ? <AlertTriangle className="size-4 text-warn shrink-0 mt-0.5" aria-hidden /> : <CircleDashed className="size-4 text-muted shrink-0 mt-0.5" aria-hidden />}
        <span className="min-w-0">{value}</span>
      </p>
      <p className="text-[11.5px] text-muted mt-1.5">{note}</p>
    </div>
  );
}

export function Integrations() {
  const { projectId, detail, runs } = useProject();
  const info = useAsync(() => api.integrations(projectId ?? undefined), [projectId]);
  if (info.loading && !info.data) return <Spinner />;
  if (info.error) return <ErrorNote error={info.error} onRetry={info.reload} />;
  const d = info.data!;
  const last = d.activity[0];
  const kiroCall = d.activity.find((a) => /kiro/i.test(a.client ?? ''));
  const mcpRun = runs.find((r) => r.trigger === 'mcp');
  const returned = mcpRun ? d.activity.find((a) => a.tool === 'run_verification' && a.runId === mcpRun.runId) : undefined;
  return (
    <div className="space-y-5 kp-in">
      <PageHeader title="Integrations" description="Connect Kiro to KiroProof through the Model Context Protocol (MCP). Everything on this page comes from files and records on this machine." />

      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <StatusTile
          label="MCP server"
          ok={d.cliBuilt}
          warn={!d.cliBuilt}
          value={d.cliBuilt ? 'Built and ready to launch' : 'Not built — run npm run build'}
          note="Kiro starts it on demand over stdio; there is no always-on process."
        />
        <StatusTile
          label="Configured in Kiro"
          ok={!!d.kiro?.configured && !d.kiro.disabled}
          warn={!!d.kiro?.disabled}
          value={d.kiro?.configured ? <>{d.kiro.disabled ? 'Present but disabled' : 'Configured'} <span className="text-muted font-normal">in <Mono>{d.kiro.file}</Mono>{d.kiro.scope ? ` (${d.kiro.scope})` : ''}</span></> : 'No KiroProof entry found'}
          note="Read from Kiro's mcp.json. Being configured does not mean Kiro is open."
        />
        <StatusTile
          label="Kiro connection"
          ok={!!kiroCall}
          value={kiroCall ? <>Kiro called <Mono>{kiroCall.tool}</Mono> {relTime(kiroCall.at)}</> : last ? <>Last call from {last.client ?? 'an MCP client'} {relTime(last.at)}</> : 'No tool calls recorded yet'}
          note={kiroCall ? <>Client reported itself as <Mono>{kiroCall.client}</Mono>. Inferred from recorded calls — KiroProof cannot see whether Kiro is running right now.</> : 'Shown only after a real tool call reaches the MCP server.'}
        />
        <StatusTile
          label="Latest verification via MCP"
          ok={!!mcpRun && mcpRun.status === 'passed'}
          warn={!!mcpRun && mcpRun.status !== 'passed'}
          value={mcpRun ? <><Link className="font-mono text-accent hover:underline" to={`/verification?run=${mcpRun.runId}`}>{mcpRun.runId}</Link> <StatusBadge size="sm" status={mcpRun.status} /></> : 'None yet'}
          note={mcpRun ? (returned ? <>Result returned to the client {relTime(returned.at)}: “{returned.result ?? 'ok'}”</> : 'Run stored; no matching tool response was recorded (older server version, or the call was interrupted).') : 'Runs Kiro starts with run_verification appear here.'}
        />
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
          <Card title={<span className="flex items-center gap-1.5"><Activity className="size-4" aria-hidden />Recent MCP requests</span>} padded={false}>
            {d.activity.length === 0 ? <p className="px-4 py-4 text-[13px] text-muted">No tool calls recorded on this machine yet. They appear here as soon as Kiro calls a KiroProof tool.</p> : (
              <ul className="divide-y divide-line max-h-96 overflow-y-auto">
                {d.activity.map((a, i) => (
                  <li key={i} className="px-4 py-2.5 text-[12.5px] hover:bg-card2 transition-colors">
                    <div className="flex items-center gap-2">
                      <StatusIcon status={a.ok ? 'passed' : 'error'} />
                      <Mono className="text-fg">{a.tool}</Mono>
                      {a.client && <span className="rounded border border-line px-1.5 text-[11px] text-muted truncate max-w-[9rem]">{a.client}</span>}
                      <span className="ml-auto text-muted text-[11.5px] shrink-0" title={new Date(a.at).toLocaleString()}>{relTime(a.at)}</span>
                    </div>
                    {(a.result || a.runId || !a.ok) && (
                      <p className="mt-0.5 ml-6 text-muted truncate">
                        {a.runId && <Link className="font-mono text-accent hover:underline mr-1.5" to={`/verification?run=${a.runId}`}>{a.runId}</Link>}
                        {!a.ok ? <span className="text-bad">returned an error</span> : a.result && a.result !== a.runId ? a.result.replace(a.runId ?? '\u0000', '').trim() : ''}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <p className="px-4 py-2 border-t border-line text-[11.5px] text-muted">Recorded by the MCP server after each tool call returns. Older entries may lack client and result details.</p>
          </Card>
        </div>
      </div>
    </div>
  );
}
