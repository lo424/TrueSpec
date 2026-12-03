# Architecture

See also `.kiro/specs/kiroproof-mvp/design.md` and `.kiro/steering/architecture.md`.

## Packages
| Package | Depends on | Responsibility |
|---|---|---|
| `@kiroproof/core` | zod | Config schema, requirement parsers & ambiguity detection, test suggestions, path safety, redaction, atomic JSON I/O, run storage, comparison, project registry, repair records |
| `@kiroproof/report-generator` | core (types) | `RunReport → self-contained HTML` |
| `@kiroproof/verification-engine` | core, report-generator, playwright, @axe-core/playwright | `runVerification()` — executes tests, captures evidence, emits events, writes the run directory |
| `@kiroproof/server` | core, engine, fastify | Local API, SSE event stream, run orchestration (one active run per project), static dashboard |
| `@kiroproof/mcp-server` | core, engine, MCP SDK | MCP tools/resources over stdio |
| `kiroproof` (CLI) | all of the above | Terminal UX; launches `serve` and `mcp` |
| `apps/dashboard` | React, react-router, Tailwind, lucide | UI only — never computes pass/fail |

## Data flow
```
kiroproof.config.json ─┐
requirements sources ──┴─ loadProject() ─ validate (Zod) ─ merge imported requirements ─ ambiguity flags
                                   │
                         runVerification()
            preflight (app reachable?) → launch Chromium → per test: new context →
            steps → evidence (screenshot/trace/console/network/axe) → TestResult
                                   │ events: run-started, test-started, step-finished, test-finished, log, run-finished
               ┌───────────────────┼──────────────────────┐
           CLI output        SSE → dashboard          MCP tool result
                                   │
          .kiroproof/runs/<RUN-ID>/ report.json · summary.json · report.html · screenshots/ · traces/ · logs/
```

## Status model
Tests: `passed | failed | error | skipped | not-run`. Requirements: `verified` (all its tests ran and passed) · `failed` · `not-run` · `untested`.
Run: run error → `error`; cancelled → `cancelled`; any failed/error test → `failed`; ≥1 passed → `passed`; nothing executed → `error`.

## Storage
- `<project>/.kiroproof/runs/RUN-YYYYMMDD-HHMMSS-xxxx/` — written atomically (temp file + rename). Corrupted reports are listed as corrupted and skipped by "latest".
- `<project>/.kiroproof/repairs.json` — agent-recorded repair attempts.
- `~/.kiroproof/state.json` (`$KIROPROOF_HOME`) — approved projects, active project, preferences.
- `~/.kiroproof/mcp-activity.json` — last 50 MCP tool calls (tool name, time, ok).

## Security boundaries
Described in [SECURITY.md](../SECURITY.md).
