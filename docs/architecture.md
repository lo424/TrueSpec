# Architecture

See also `.kiro/specs/truespec-mvp/design.md` and `.kiro/steering/architecture.md`.

## Packages
| Package | Depends on | Responsibility |
|---|---|---|
| `@truespec/core` | zod | Config schema, requirement parsers & ambiguity detection, test suggestions, path safety, redaction, atomic JSON I/O, run storage, comparison, project registry, repair records |
| `@truespec/report-generator` | core (types) | `RunReport → self-contained HTML` |
| `@truespec/verification-engine` | core, report-generator, playwright, @axe-core/playwright | `runVerification()` — executes tests, captures evidence, emits events, writes the run directory |
| `@truespec/server` | core, engine, fastify | Local API, SSE event stream, run orchestration (one active run per project), static dashboard |
| `@truespec/mcp-server` | core, engine, MCP SDK | MCP tools/resources over stdio |
| `truespec` (CLI) | all of the above | Terminal UX; launches `serve` and `mcp` |
| `apps/dashboard` | React, react-router, Tailwind, lucide | UI only — never computes pass/fail |

## Data flow
```
truespec.config.json ─┐
requirements sources ──┴─ loadProject() ─ validate (Zod) ─ merge imported requirements ─ ambiguity flags
                                   │
                         runVerification()
            preflight (app reachable?) → launch Chromium → per test: new context →
            steps → evidence (screenshot/trace/console/network/axe) → TestResult
                                   │ events: run-started, test-started, step-finished, test-finished, log, run-finished
               ┌───────────────────┼──────────────────────┐
           CLI output        SSE → dashboard          MCP tool result
                                   │
          .truespec/runs/<RUN-ID>/ report.json · summary.json · report.html · screenshots/ · traces/ · logs/
```

## Status model
Tests: `passed | failed | error | skipped | not-run`. Requirements: `verified` (all its tests ran and passed) · `failed` · `not-run` · `untested`.
Run: run error → `error`; cancelled → `cancelled`; any failed/error test → `failed`; ≥1 passed → `passed`; nothing executed → `error`.

## Storage
- `<project>/.truespec/runs/RUN-YYYYMMDD-HHMMSS-xxxx/` — written atomically (temp file + rename). Corrupted reports are listed as corrupted and skipped by "latest".
- `<project>/.truespec/repairs.json` — agent-recorded repair attempts.
- `~/.truespec/state.json` (`$TRUESPEC_HOME`) — approved projects, active project, preferences.
- `~/.truespec/mcp-activity.json` — last 50 MCP tool calls (tool name, time, ok).

## Security boundaries
Described in [SECURITY.md](../SECURITY.md).
