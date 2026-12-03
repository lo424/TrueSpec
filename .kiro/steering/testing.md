---
inclusion: always
---
# Testing rules

- Every module in `core` has unit tests in `tests/unit/<module>.test.ts` (Vitest).
- Engine, storage, CLI, MCP and API changes need an integration test in `tests/integration/` that runs the real thing
  (real Chromium against `examples/student-dashboard`, real child process for the CLI, in-memory MCP client, `fastify.inject`).
- Dashboard flows are covered by Playwright Test in `tests/e2e/`.
- Test names describe behavior: `it("marks unexecuted tests as not-run, never passed")`.
- Never weaken an assertion or delete a test to get green; fix the cause or document why the spec changed.
- Evidence requirement: a failing engine test must assert that a screenshot and `failure.expected/actual` exist.
- Both demo variants must be exercised: broken store → specific tests fail; correct store → all pass.
- Quality gate before "done": `npm run typecheck && npm run lint && npm test && npm run build && npm run test:e2e`.
