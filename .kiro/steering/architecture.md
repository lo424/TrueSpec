---
inclusion: always
---
# Architecture

See `#[[file:.kiro/specs/kiroproof-mvp/design.md]]` for the full design.

## Package boundaries (enforced by imports)
- `packages/core` — Zod schemas, types, requirement parsers, ambiguity checks, path safety, redaction, run storage, comparison, project registry. **No** Playwright / Fastify / MCP imports.
- `packages/report-generator` — pure `RunReport → HTML`.
- `packages/verification-engine` — Playwright execution, evidence capture, events, cancellation. Exposes `runVerification()`.
- `packages/server` — Fastify API + SSE + serves the built dashboard. Owns run orchestration (one active run per project).
- `packages/mcp-server` — stdio MCP tools; thin layer over core + engine.
- `packages/cli` — `kiroproof` binary; delegates to the packages above.
- `apps/dashboard` — React UI; reads everything from `/api`, never computes pass/fail.

## Data flow
config → `loadProject()` (validate + merge imported requirements) → `runVerification()` → events (SSE / CLI / MCP) →
`.kiroproof/runs/<id>/report.json` (atomic) → report.html → dashboard / MCP / CLI readers.

## Rules
- New behavior goes in the lowest package that can own it; UI and MCP stay thin.
- Anything that reads a path from user input goes through `resolveInside()`.
- Anything that writes reports goes through `writeJsonAtomic()`.
- Errors crossing a package boundary are `KiroProofError { code, message, hint }`.
