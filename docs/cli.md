# CLI reference

Inside this repository: `npm run kiroproof -- <command>` (or `node packages/cli/dist/index.js <command>`). All commands default to the current directory; use `-p, --project <dir>`.

| Command | Description |
|---|---|
| `init [--name] [--base-url] [--yes]` | Shows the files it would create; writes only with `--yes`; never overwrites an existing config. |
| `verify [--test ID]… [--label text] [--headed] [--json] [--junit file]` | Runs verification. Ctrl+C cancels cleanly (unfinished tests are `not-run`). `--junit` also writes JUnit XML for CI test viewers. |
| `report [--run ID \| --latest] [--json \| --markdown]` | Prints a stored report (latest completed by default). `--markdown` prints a summary table for `$GITHUB_STEP_SUMMARY` or a PR comment. |
| `requirements [--json]` | Requirements with tests, latest status, acceptance criteria proven, and ambiguity warnings. |
| `history [--json]` | All stored runs, newest first; corrupted reports are flagged, not fatal. |
| `compare [base] [head] [--json]` | Newly passing / failing / unchanged / added / removed tests. Warns if the config changed. |
| `doctor [--json]` | Node version, Chromium, state dir, config validity, app reachability, dashboard build. |
| `serve [--port 4317]` | Dashboard + API on 127.0.0.1. Non-loopback hosts are refused. |
| `mcp --project <dir>… [--no-registry]` | MCP server on stdio for Kiro. stdout is the protocol channel; logs go to stderr. |

## Exit codes
| Code | Meaning |
|---|---|
| 0 | Run passed / command succeeded |
| 1 | At least one test failed or errored |
| 2 | Usage or configuration problem (missing/invalid config, unknown test ID, bad flag) |
| 3 | Run error: app unreachable, browser missing, cancelled, nothing executed |

## CI example
```yaml
- run: node examples/student-dashboard/server.mjs &     # or start your own app
- run: npx kiroproof verify --junit kiroproof-results/junit.xml
- if: always()
  run: npx kiroproof report --latest --markdown >> "$GITHUB_STEP_SUMMARY"
```
Skipped and not-run tests are written as `<skipped>` in the JUnit XML, never as passing. This repository's own workflow ([.github/workflows/ci.yml](../.github/workflows/ci.yml)) does exactly this. It also checks that the intentionally broken example fails on exactly `TEST-003`, `TEST-007` and `TEST-008`.

### Selecting tests
```bash
kiroproof verify --test TEST-007                 # one test (repeatable)
kiroproof verify --requirement REQ-010           # every test of a requirement (repeatable, or comma-separated)
kiroproof verify --tag smoke                     # tests whose "tags" include smoke
```
Filters combine as a union. An unknown requirement ID, or filters that match no tests, exit with code 2.

### More options
```bash
kiroproof verify --browser webkit                # chromium (default), firefox or webkit
kiroproof verify --update-baselines              # accept current screenshots as the new visual baselines
kiroproof report --latest --pdf report.pdf       # PDF of the HTML report (also a "PDF" link on the Verification page)
kiroproof serve --read-only                      # viewer mode: results visible, runs and edits refused
```

### Mutation testing
```bash
kiroproof mutate -p ./my-app --file src/store.js            # preview the planted bugs; changes nothing
kiroproof mutate -p ./my-app --file src/store.js --yes      # run them
```
Needs a passing suite first. Each mutant is one small, behaviour-changing edit (`===`→`!==`, `>`→`>=`, `&&`→`||`, removed `.trim()`, dropped `!`, …), written into the file, verified with the full suite, then reverted — the original is always restored, also on Ctrl+C. **Killed** means a test caught it; **survived** means no test noticed, which points at a missing test (often a boundary). Exit code 1 if anything survived. Mutant runs are kept in `.kiroproof/mutation-runs/`, outside History. The app must reload the file without a rebuild (static files or a dev server).

### Audit log
Every state-changing dashboard request and every state-changing MCP tool call (`run_verification`, `record_repair_attempt`) is appended to `~/.kiroproof/audit.jsonl` with time, OS user, source, action and result; see **Settings → Audit log**. KiroProof is local-first and has no user accounts: the audit log and read-only mode are its team features.
