<div align="center">

# TrueSpec

### Don't trust generated code. Verify it.

**Kiro writes the spec. TrueSpec proves it — one acceptance criterion at a time.**

Local-first · Open source (MIT) · No account · No AI key required · Chromium via Playwright · MCP server for Kiro

**[▶ Watch the demo](https://lo424.github.io/TrueSpec/) · [Open a real failing report](https://lo424.github.io/TrueSpec/report.html)** — no install needed

</div>

![TrueSpec verification view showing a failing persistence test with expected vs actual values and the execution sequence](docs/images/verification.png)

---

## The problem

AI coding agents produce features that *look* finished. A beautiful screenshot doesn't tell you that:

- the assignment you just created disappears when you refresh,
- a title of only spaces is accepted,
- "mark complete" never persists.

"The AI says it works" is not the same as "the software was tested against the requirement".

## The solution

TrueSpec connects **requirements → executable browser checks → recorded evidence**, and hands that evidence to Kiro over MCP so the agent can fix the failure and **prove the fix by re-running verification**.

```
Connect project → Define requirements → Verify → Inspect evidence → Fix (Kiro) → Verify again
```

Pass/fail always comes from executed checks, never from a model's opinion.

### Why not just Playwright (or Playwright MCP)?

Playwright drives a browser. TrueSpec uses it, and adds the parts an agent workflow is missing:

| | Playwright / Playwright MCP | TrueSpec |
|---|---|---|
| Knows **which requirement** a check proves | — | Every test links to a requirement and to specific **EARS acceptance criteria** from your Kiro spec |
| Shows what is **not** proven | — | Criteria with no test are flagged "No test"; vague requirements ("fast", "user-friendly") are flagged as unverifiable |
| Evidence an agent can act on | Raw traces / snapshots | Failed step, expected vs actual, screenshot (sent to Kiro as an image), console, network, repro steps, scope note |
| Agent claims "fixed" | Taken at its word | A repair is **verified** only when a later run passes that test |
| History | Per run | Run comparison: newly passing / newly failing / unchanged |
| Who writes the checks | Code | Declarative JSON steps, no JavaScript, safe to let an agent edit |

### Frankenstein, on purpose
Built for **Kiroween 2026 · Frankenstein**. TrueSpec stitches together parts that don't normally share a body: Kiro's EARS specs, a real Chromium, axe-core accessibility scanning, an MCP server, a CLI with CI output, and a live dashboard. Together they become one thing that can tell an agent "no, it isn't done yet" and show why.

## Features

| | |
|---|---|
| **Acceptance-criteria traceability** | Tests declare `"criteria": [2]`; each criterion shows *verified / failed / not run / no test*. A requirement can't look fully proven when half its criteria were never checked. [Details](docs/configuration.md#acceptance-criteria-traceability-criteria) |
| **Requirement analysis** | Imports TrueSpec Markdown, Kiro spec `requirements.md` (EARS) and JSON. Detects every `.kiro/specs/*/requirements.md` in a project automatically. Flags unmeasurable requirements ("fast", "user-friendly") instead of pretending they're testable. Rule-based test suggestions (no AI) are added as *skipped drafts* until you finish them. |
| **Verification engine** | Real Chromium (Playwright). 22 declarative actions/assertions, accessible locators (`role`, `label`, `testId`), fresh isolated browser context per test, per-step timing, cancellation, transient-only retries reported per attempt. No JavaScript in configs. |
| **Evidence** | Failure screenshots (password fields masked), Playwright traces, expected vs actual, page URL, browser console errors, failed network requests (no headers or bodies), axe-core accessibility results, reproduction steps and a plain-language **scope** statement saying what each check does *not* prove. |
| **Reports** | Atomic `report.json` + `summary.json`, and a self-contained `report.html` with embedded screenshots you can send to a teammate. |
| **Dashboard** | Overview, Requirements, Verification (live progress over SSE), Evidence, History (run comparison), Integrations, Settings. Every number comes from the API. |
| **CLI & CI** | `truespec init · verify · report · requirements · history · compare · doctor · serve · mcp`. `--json`, `--junit` (JUnit XML) and `--markdown` (GitHub step summary / PR comment) output; CI-friendly exit codes. This repo's own CI checks that TrueSpec catches the broken example app. |
| **MCP for Kiro** | 8 tools over stdio, including `get_failure_evidence` (returns the screenshot as an image) and `record_repair_attempt`. A repair is marked *verified* only when a later run passes the test. |
| **Beyond the browser basics** | Visual regression baselines with diff images · Firefox & WebKit · HTTP API steps · performance budgets · mutation testing (`truespec mutate`) · self-healing locator *suggestions* · optional Claude-drafted tests (added as skipped drafts) · PDF reports · webhook notifications (Slack/Teams/Discord) · GitHub, GitLab & Bitbucket links · audit log and read-only viewer mode. |
| **Security** | Loopback-only server with Host/Origin/JSON guards, approved-project allowlist, path-traversal and symlink protection, secret redaction, `TRUESPEC_*` env-only credentials. See [SECURITY.md](SECURITY.md). |

## Architecture

```
 requirements.md / JSON / truespec.config.json
                │
        @truespec/core ─────────── Zod schema, parsers, ambiguity, path safety, redaction, storage, comparison
                │
 @truespec/verification-engine ─── Playwright runner, evidence capture, events, cancellation
                │
 @truespec/report-generator ────── self-contained report.html
                │
   ┌────────────┼───────────────────────┐
 truespec   @truespec/server        @truespec/mcp-server
 (CLI)       Fastify 127.0.0.1 + SSE  stdio MCP tools for Kiro
                 ▲
           apps/dashboard (React 19 · Vite · Tailwind 4 · lucide)
```

Everything is stored on disk under `<project>/.truespec/runs/<RUN-ID>/` — no database. Details: [docs/architecture.md](docs/architecture.md).

## Screenshots

| Overview | Requirements |
|---|---|
| ![Overview](docs/images/overview.png) | ![Requirements](docs/images/requirements.png) |
| **Acceptance criteria, each with its own evidence** | **History & repair loop** |
| ![Acceptance criteria for REQ-006, each failing with its covering test](docs/images/criteria.png) | ![History](docs/images/history.png) |
| **Kiro integration** | |
| ![Integrations](docs/images/integrations.png) | |

## Installation

Prerequisites: **Node.js 20.19+** (22 LTS recommended), npm 10+, Git.

```bash
git clone <this repository> truespec
cd truespec
npm install
npm run setup          # downloads Chromium for Playwright, then builds everything
```

## Quick start (2 minutes, with the example app)

```bash
npm run demo           # starts the example app (:4400) and the dashboard (:4317); Ctrl+C stops both
```

Open http://localhost:4317 → **Open example project** → **Run verification**. All 17 tests pass and every acceptance criterion is linked to a test. Open `REQ-010` to see how a once-vague requirement ("should feel fast and user-friendly") was rewritten with measurable targets: 1.5 s to a usable form, 500 ms to list a new assignment, and keyboard-only entry. If tests pass but a criterion has no test, TrueSpec shows the requirement as **Partially verified**, never as Verified.

Now break it on purpose and verify again (in a second terminal):

```bash
npm run demo:break     # installs an INTENTIONALLY broken store.js (labelled as such)
```

Run verification again: `TEST-003` (whitespace title) and `TEST-007` / `TEST-008` (persistence) fail, with screenshots, expected vs actual values and reproduction steps. Fix it with Kiro (see below) or `npm run demo:fix`, and re-run to see it pass. History shows both runs and **Compare** lists the newly passing tests.

## Configuration

A project needs a `truespec.config.json` (create one with `truespec init --yes`, or from the dashboard — it always shows what it will write first):

```json
{
  "$schema": "https://raw.githubusercontent.com/<owner>/truespec/main/schemas/truespec.config.schema.json",
  "name": "Student Dashboard",
  "baseURL": "http://localhost:4400",
  "requirementSources": ["requirements.md"],
  "requirements": [
    {
      "id": "REQ-006", "title": "Persistence", "category": "persistence", "priority": "critical",
      "tests": [{
        "id": "TEST-007", "name": "Assignment survives a page refresh",
        "steps": [
          { "action": "navigate", "path": "/" },
          { "action": "fill", "target": { "label": "Title", "exact": true }, "value": "Genetics Worksheet" },
          { "action": "select", "target": { "label": "Course", "exact": true }, "value": "Biology" },
          { "action": "fill", "target": { "label": "Due date", "exact": true }, "value": "2030-01-20" },
          { "action": "click", "target": { "role": "button", "name": "Add assignment" } },
          { "action": "reload" },
          { "action": "expectVisible", "target": { "text": "Genetics Worksheet" } }
        ]
      }]
    }
  ]
}
```

Full reference (all actions, locators, timeouts, evidence, retries, credentials): [docs/configuration.md](docs/configuration.md).

## CLI

```bash
truespec verify -p ./my-app                 # run everything
truespec verify --test TEST-007 --headed    # one test, visible browser
truespec report --latest                    # print the latest report
truespec requirements                       # status + ambiguity warnings
truespec compare                            # previous run → latest run
truespec doctor                             # environment check
```

Exit codes: `0` passed · `1` tests failed · `2` usage/config error · `3` run error (app unreachable, browser missing, cancelled). Inside this repo use `npm run truespec -- <command>`. More: [docs/cli.md](docs/cli.md).

## Dashboard

`npm start` (or `truespec serve`) serves the dashboard at **http://localhost:4317**, bound to 127.0.0.1 only. Keyboard: `Alt+1…8` switches pages; every control is reachable by Tab; status is always icon + text.

## MCP setup (Kiro)

Add to `.kiro/settings/mcp.json` in your project (or `~/.kiro/settings/mcp.json`), using absolute paths:

```json
{
  "mcpServers": {
    "truespec": {
      "command": "node",
      "args": ["/abs/path/truespec/packages/cli/dist/index.js", "mcp", "--project", "/abs/path/to/your/app"],
      "disabled": false,
      "autoApprove": ["get_project_status", "list_requirements", "get_latest_report", "get_test_details", "get_failure_evidence", "compare_runs"]
    }
  }
}
```

The dashboard's **Integrations** page generates this snippet with your real paths. Then ask Kiro:

> Use TrueSpec to verify this project. For each failing test get the failure evidence, fix the cause, record the repair, then run verification again and report the real result.

Tools: `run_verification`, `get_latest_report`, `get_test_details`, `get_failure_evidence`, `list_requirements`, `get_project_status`, `compare_runs`, `record_repair_attempt`. Guide: [docs/mcp-integration.md](docs/mcp-integration.md).

## Example project

[`examples/student-dashboard`](examples/student-dashboard) — a dependency-free Student Assignment Dashboard (create, edit, filter, complete, persistence, validation, overdue, invalid dates) with 10 requirements, 17 tests and 11 acceptance criteria, each criterion linked to a test (including measurable load-time, update-time and keyboard criteria for REQ-010). `demo/store.buggy.js` is the clearly-labelled broken variant.

## Testing

```bash
npm run typecheck && npm run lint
npm test               # 113 Vitest unit, property-based and integration tests (real Chromium, real MCP client, real CLI process)
npm run test:e2e       # Playwright: dashboard flow incl. broken → fixed → compare, keyboard and mobile
```

## Limitations

- **Chromium only.** The engine is structured for more browsers, but none are tested.
- **Declarative steps only.** No custom JavaScript, network mocking or multi-tab flows yet.
- **Requirement analysis is rule-based.** It detects vague wording and proposes templates; it does not understand arbitrary prose. No AI provider is integrated.
- **Coverage ≠ correctness.** A verified requirement means its defined tests passed — nothing more.
- **Traces can contain typed values.** They are disabled for tests using `{ "env": … }` secrets, and stay on your machine.
- Kiro hook trigger identifiers in `.kiro/hooks/` follow the Kiro 1.0 docs; verify them against your installed Kiro version.

## Roadmap

Live CI dashboards across branches · signed (not just checksummed) verification records · cloud browser grids · shared team servers with real accounts. Ideas welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
