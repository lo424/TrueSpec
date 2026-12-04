# Devpost draft: KiroProof

> **Draft.** Copy each section into the matching Devpost field, then edit it in your own voice.
> Lines marked **[FILL]** depend on what Kiro actually does tomorrow. Replace them with what happened or delete them. Never leave a claim you didn't observe.
> Delete this file before publishing, or keep it as process notes.

**Tagline (≤ 200 chars):** Kiro writes the spec. KiroProof proves it. Real browser evidence for every acceptance criterion, fed back to Kiro over MCP so it can't call a feature "done" until it is.

**Category:** Frankenstein

---

## Inspiration
AI coding agents are very good at producing features that *look* finished. The screenshot is beautiful, the agent says "done", and then you refresh the page and your data is gone.
Kiro already pushes development toward specs: requirements with acceptance criteria before code. But there's no last step that answers the obvious question: **did the code actually satisfy those criteria?** "The AI says it works" isn't evidence. We wanted an honest referee that sits between the spec and the agent.

## What it does
KiroProof connects **requirements → executable browser checks → recorded evidence**, and gives that evidence to Kiro.

- **Reads your spec.** Imports Kiro `requirements.md` files (EARS acceptance criteria), plain Markdown or JSON, and auto-detects every `.kiro/specs/*` in a project. Vague requirements like "should feel fast" are flagged as unverifiable instead of being silently "passed".
- **Verifies in a real browser.** Declarative test steps (no JavaScript) run in isolated Chromium contexts via Playwright, with accessibility scanning (axe-core).
- **Proves each acceptance criterion.** Every test declares which criteria it covers, so a requirement whose tests pass but whose criteria are not all tested shows as "Partially verified", never as a misleading green check.
- **Records evidence.** Failed step, expected vs actual, screenshot (password fields masked), console errors, failed requests, Playwright trace, reproduction steps, and a note on what the test *doesn't* prove.
- **Closes the loop with Kiro over MCP.** Kiro can run verification, fetch the failure evidence (the screenshot arrives as an image), fix the code, record the repair and re-run. A repair only counts as **verified** when a later run passes.
- **Works everywhere you are.** Dashboard with live progress and run comparison, CLI with CI exit codes, JUnit XML and GitHub step summaries, and a self-contained HTML report you can send to anyone.

Everything runs locally: no account, no API key, server bound to 127.0.0.1, approved folders only, secrets redacted.

## How we built it
- **TypeScript monorepo:** `core` (Zod schema, requirement parsers, path safety, storage), `verification-engine` (Playwright runner and evidence capture), `report-generator`, `server` (Fastify + SSE), `mcp-server` (official MCP SDK, stdio), `cli`, and a React 19 + Tailwind 4 dashboard.
- **Example app:** a dependency-free Student Assignment Dashboard, plus a clearly labelled *intentionally broken* variant for the demo.
- **Tooling, honestly:** the initial implementation was written with Claude Code (Anthropic's coding assistant) before the Kiro work started.
  - **[FILL]** What Kiro did. Pull it from `docs/kiro-usage.md`:
    - how `tasks.md` was generated and which tasks Kiro executed from the spec;
    - which hooks fired and what they caught;
    - which steering rules changed Kiro's output;
    - what the `security-reviewer` agent found;
    - the MCP repair loop with real run IDs and Kiro's diff.

## Challenges we ran into
- **Honest status semantics.** It's easy to accidentally count a skipped test as passing, or call a requirement verified when only some of its tests ran. Run, requirement and criterion status are derived by explicit rules, and they're unit-tested to never fold skipped or not-run results into "passed".
- **Evidence an agent can actually use.** Raw traces are too big for an agent. We had to decide what goes into a failure: the failed step, expected vs actual, one screenshot, and reproduction steps.
- **Security of a local tool that runs browsers.** It blocks DNS rebinding (Host/Origin checks), path traversal and symlinks, and keeps credentials out of traces and screenshots. No arbitrary JS from configs or MCP.
- **Race conditions.** For example, a run ID event that fired before the run promise existed. That one hung the dashboard's Run button until we caught it.
- **[FILL]** Anything that was hard in Kiro (hook trigger names, MCP setup on Windows, …).

## Accomplishments that we're proud of
- The full loop works for real: the broken example fails exactly 3 tests with evidence, Kiro **[FILL: fixed it / attempted it]**, and the re-run shows 3 newly passing tests and **Verified passing** repairs.
- Criterion-level traceability. You can see which parts of a spec are proven and which aren't.
- Our own CI uses KiroProof on itself. It must pass the correct example *and* fail the broken one on exactly the expected tests.
- **[FILL]** Test counts at submission time (`npm test`, `npm run test:e2e`).

## What we learned
- "Done" needs a definition an agent can't argue with. Acceptance criteria plus executed checks give one.
- Agents fix bugs much better from concrete evidence (screenshot, expected vs actual) than from "it doesn't work".
- **[FILL]** What spec-driven development in Kiro taught you compared to vibe coding.

## What's next for KiroProof
- Property-based invariants and visual regression with explicit baselines.
- Firefox and WebKit.
- A Kiro power / hook pack, so "verify on task completion" works in any Kiro project with one install.
- Optional AI-drafted tests for untested criteria. They'd still be added as *skipped drafts*: a model never decides pass/fail.

## Built with
typescript · node.js · playwright · chromium · axe-core · model-context-protocol · fastify · react · vite · tailwindcss · zod · vitest · kiro

---

## Video script checklist (≤ 3:00, public YouTube)
1. **0:00 Problem.** Add an assignment, refresh, it's gone.
2. **0:20 Spec → KiroProof.** Requirements page: criteria proven counts, coverage bar, and REQ-010 rewritten from "feel fast" to measurable targets.
3. **0:50 Verify.** Live progress → 3 failing → TEST-007 evidence.
4. **1:25 Kiro over MCP.** Tool calls, the screenshot arriving in Kiro, the fix, the re-run.
5. **2:20 Proof.** All passed, Compare shows 3 newly passing, repairs show Verified passing, REQ-008 at 2/2 (if you did step 4b).
6. **2:45 Close.** Spec/steering/hooks/agents panels in Kiro. *"AI can generate the code. KiroProof gives you evidence that it works."*
