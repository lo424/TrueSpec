# Design Document — KiroProof MVP

## Overview

```
 requirements.md / JSON / kiroproof.config.json
                │
        @kiroproof/core  ── schema (Zod), requirement parsers, ambiguity checks,
                │           path safety, redaction, run storage, comparison, registry
                ▼
 @kiroproof/verification-engine ── Playwright (Chromium) runner, step executor,
                │                  evidence capture, events, cancellation, retries
                ▼
 @kiroproof/report-generator ── self-contained report.html
                │
   ┌────────────┼──────────────────────────┐
   ▼            ▼                          ▼
 kiroproof   @kiroproof/server          @kiroproof/mcp-server
 (CLI)       Fastify on 127.0.0.1       stdio MCP server for Kiro
             + SSE + dashboard static
                 ▲
           apps/dashboard (React + Vite + Tailwind)
```

Every consumer (CLI, dashboard API, MCP) calls the same `runVerification()` and reads the same files,
so a run started from Kiro appears in the dashboard history and vice versa. (Satisfies KP-3, KP-6, KP-7, KP-8.)

## Package boundaries

| Package | Responsibility | Must not |
|---|---|---|
| `core` | Types, Zod schemas, parsing, path safety, redaction, storage, comparison, project registry | Import Playwright, Fastify or MCP |
| `report-generator` | Pure function `RunReport → HTML string` | Touch the network |
| `verification-engine` | Execute tests, collect evidence, write the run directory | Modify user source code |
| `server` | HTTP API, SSE, static dashboard, run orchestration (one active run per project) | Bind to non-loopback without an explicit flag |
| `mcp-server` | MCP tools/resources over stdio | Run shell commands, return env vars |
| `cli` | Argument parsing and terminal output; launches `serve` and `mcp` | Change a project without `init --yes` or confirmation |
| `apps/dashboard` | UI only; all data via `/api` | Compute pass/fail itself |

## Data model

### Configuration (`kiroproof.config.json`)

`version`, `name`, `baseURL`, optional `allowedOrigins`, `requirementSources[]`, `browser`, `timeouts`,
`evidence` (`screenshots`, `trace`, `retainRuns`), `retries`, `accessibility`, `requirements[]`.
Each requirement holds `tests[]`, each test holds declarative `steps[]` (a Zod discriminated union on
`action`). Targets are either a Playwright selector string or a structured locator
(`{ role, name }`, `{ label }`, `{ testId }`, `{ text }`, `{ placeholder }`) — structured locators are preferred.
Fill values may be `{ "env": "KIROPROOF_…" }`; only `KIROPROOF_`-prefixed variables are readable and the
value is always redacted.

### Run report (`report.json`)

`runId`, `status` (`passed|failed|error|cancelled`), `summary` counts for all five test statuses,
`requirements[]` with run status (`verified|failed|not-run|untested`), `tests[]` with `steps[]`,
`attempts[]`, `failure { stepIndex, message, expected, actual, url }`, `evidence[]`, `console`, `network`,
`accessibility`, `reproduction[]`, `scope`, plus `coverage`, `configHash`, `environment`, `runError`.

### Overall status rules

1. Run-level error (invalid config, unreachable app, missing browser, nothing executed) → `error`.
2. Cancelled → `cancelled`.
3. Any test `failed` or `error` → `failed`.
4. Otherwise, at least one `passed` → `passed`.

Requirement status: `untested` (no tests) · `not-run` (tests exist, none executed) · `failed` (any
executed test failed/errored) · `verified` (all its tests executed and passed).

## Storage

```
<project>/.kiroproof/
  runs/RUN-YYYYMMDD-HHMMSS-xxxx/  report.json  summary.json  report.html  screenshots/ traces/ logs/
  repairs.json                     agent-recorded repair attempts
~/.kiroproof/ (or $KIROPROOF_HOME)
  state.json                       approved projects, active project, preferences
  mcp-activity.json                last MCP tool calls (used for honest connection status)
```

Writes go to a temp file then `rename` (atomic). Run IDs sort chronologically.

## Security design (KP-9)

- `resolveInside(root, rel)` resolves, normalizes, rejects `..` escapes, absolute paths and symlinks
  whose real path leaves the root.
- Fastify binds `127.0.0.1`; an `onRequest` hook rejects non-loopback `Host` headers (DNS rebinding) and
  foreign `Origin`s; mutating routes require `application/json`.
- Approved projects live in the registry; the API and MCP server reject any other path.
- Browser contexts are fresh per test (no user profile); navigation is restricted to allowed origins.
- `redact()` scrubs bearer tokens, JWTs, `key=value` secrets and known key prefixes.

## Repair loop (KP-7.6)

`run_verification` → `get_failure_evidence` → (Kiro edits code) → `record_repair_attempt` → `run_verification`.
The repair record stores the failing run/test and the agent's own summary; its outcome is computed only
from the next run that executed that test (`verified-passing`, `still-failing`, or `pending`).

## Criteria traceability (KP-11)
- `TestDefinition.criteria?: number[]` (1-based) links a test to acceptance criteria of its requirement (from the config or the imported source file).
- `criteriaStatus(criteria, tests, statusOf)` in `core/status.ts` is the single rule: no covering test → `untested`; any covering test failed/error → `failed`; all covering tests passed → `verified`; otherwise `not-run`.
- Computed live from the latest run for the API, CLI and MCP, so editing `criteria` takes effect without a re-run. Stored per run in `RequirementResult.criteria` for reports.
- `findRequirementSources(dir)` lists `.kiro/specs/*/requirements.md` and top-level `requirements.md` (no symlinks) for the import dialog.

## CI output (KP-12)
- `renderJUnit(report)` and `renderMarkdownSummary(report)` in `report-generator`. JUnit counts are derived from the test list itself, so totals can't disagree with the `<testcase>` elements.
- `.github/workflows/ci.yml` has two jobs: the full test suite, and dogfooding (the reference example must pass; the broken one must fail on exactly TEST-003/007/008).

## Error handling

Errors are `KiroProofError { code, message, hint }`. The CLI prints `message` and `hint`; the API returns
`{ error: { code, message, hint } }`; MCP returns `isError: true` with the same JSON. Stack traces go to
`logs/run.log` only.

## Testing strategy

- Unit (Vitest): schema, parsers, ambiguity, path safety, redaction, status aggregation, comparison, HTML report.
- Integration (Vitest): engine against the example app (correct and broken variants), storage, CLI process,
  MCP via in-memory client, API via `fastify.inject`.
- E2E (Playwright Test): dashboard → add project → run → inspect failure → evidence → history.
