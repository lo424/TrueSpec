# Contributing to KiroProof

## Setup

```bash
npm install
npx playwright install chromium
npm run build
```

## Project structure

| Path | Purpose |
|---|---|
| `packages/core` | Schemas, parsers, path safety, redaction, storage, comparison (no Playwright/Fastify/MCP) |
| `packages/verification-engine` | Playwright execution and evidence |
| `packages/report-generator` | Self-contained HTML report |
| `packages/server` | Fastify API + SSE + static dashboard |
| `packages/mcp-server` | MCP tools over stdio |
| `packages/cli` | `kiroproof` binary |
| `apps/dashboard` | React UI |
| `examples/student-dashboard` | Demo app + intentionally broken variant |
| `tests/{unit,integration,e2e}` | Vitest and Playwright Test suites |
| `.kiro/` | Kiro specs, steering, hooks and agents used to develop KiroProof |

## Development loop

```bash
npm run build:packages        # incremental tsc -b for all packages
npm run dev -w apps/dashboard # Vite on :5173, proxies /api to :4317 (run `npm start` too)
```

## Quality gate (run before opening a PR)

```bash
npm run typecheck && npm run lint && npm test && npm run build && npm run test:e2e
```

## Standards

Follow `.kiro/steering/` — in short: TypeScript strict, ESM, `KiroProofError(code, message, hint)` for expected failures, every new input surface gets a security test, and never weaken an assertion to get green. Status must never be inferred: skipped and not-run are never passed.

## Pull requests

Small, focused PRs with tests. Describe what was verified and how (commands and results).
