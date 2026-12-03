# MCP integration (Kiro)

KiroProof ships an MCP server built with the official TypeScript SDK (`@modelcontextprotocol/sdk`), using the **stdio** transport.

## 1. Build
```bash
npm install && npx playwright install chromium && npm run build
```

## 2. Configure Kiro
Kiro reads MCP servers from `.kiro/settings/mcp.json` (workspace) and `~/.kiro/settings/mcp.json` (user); workspace entries win. Use **absolute paths**:

```json
{
  "mcpServers": {
    "kiroproof": {
      "command": "node",
      "args": ["/abs/path/kiroproof/packages/cli/dist/index.js", "mcp", "--project", "/abs/path/to/app"],
      "disabled": false,
      "autoApprove": ["get_project_status", "list_requirements", "get_latest_report", "get_test_details", "get_failure_evidence", "compare_runs"]
    }
  }
}
```
The dashboard's **Integrations** page generates this with your real paths. `--project` may be repeated; projects opened in the dashboard are also allowed unless you pass `--no-registry`. `run_verification` and `record_repair_attempt` are intentionally *not* auto-approved.

This repository's own `.kiro/settings/mcp.json` uses relative paths so it works when Kiro opens the repo root as the workspace. If Kiro reports "Cannot find module", switch to absolute paths.

## 3. Check the server
```bash
node packages/cli/dist/index.js mcp --project examples/student-dashboard
# stderr: KiroProof MCP server 0.1.0 ready on stdio (1 approved project(s))
```
`tests/integration/mcp-stdio.test.ts` performs exactly this handshake with the SDK's stdio client.

## 4. Tools
| Tool | Input | Returns |
|---|---|---|
| `run_verification` | `project?`, `testIds?`, `label?` | run ID, status, counts, failures, report path |
| `get_latest_report` | `project?` | latest completed run summary |
| `get_test_details` | `project?`, `runId?`, `testId` | requirement, steps, expected/actual, evidence paths |
| `get_failure_evidence` | `project?`, `runId?`, `testId`, `includeScreenshot?` | failure, reproduction, console errors, trace path **+ screenshot image** |
| `list_requirements` | `project?` | requirements, tests, ambiguity flags, latest status, and per-criterion status (`acceptanceCriteria[]`: verified / failed / not-run / untested with covering tests) |
| `get_project_status` | `project?` | config validity, history, repair attempts with outcomes |
| `compare_runs` | `project?`, `baseRunId?`, `headRunId?` | newly passing/failing etc. |
| `record_repair_attempt` | `project?`, `runId`, `testId`, `summary`, `files?` | repair record (outcome `pending`) |

Resource: `kiroproof://projects/<id>/latest-report` (JSON).

`project` may be omitted when exactly one project is approved. Errors come back as `isError: true` with `{ "error": { "code", "message", "hint" } }`.

## 5. The repair loop
1. `run_verification` → failures.
2. `get_failure_evidence` for each failing test → Kiro sees the failed step, expected vs actual and the screenshot.
3. Kiro edits the code (KiroProof never edits code).
4. `record_repair_attempt` → logged as *pending*.
5. `run_verification` → the repair becomes **verified-passing** or **still-failing** based solely on the new run.

The dashboard shows each repair and its outcome under **History → Repair loop**, and the last MCP tool call under **Integrations** (recorded when a tool actually runs — KiroProof never claims a connection it hasn't observed).

## Example prompt
> Use KiroProof to verify the Student Assignment Dashboard. For every failing test, call get_failure_evidence, find the cause in examples/student-dashboard/public/js, fix it, call record_repair_attempt, then run_verification again and tell me the run IDs and counts.
