# Requirements Document — KiroProof MVP

## Introduction

KiroProof is a local-first verification platform for AI-generated software. It connects written
requirements to executable browser checks, records evidence of what actually happened, and exposes
that evidence to Kiro over MCP so an agent can investigate failures and re-verify its fixes.

Pass/fail status always comes from executed checks — never from a model's opinion.

Acceptance criteria use the EARS form `WHEN <event> THE SYSTEM SHALL <behavior>` (plus `IF … THEN`
for unwanted behavior). Requirement IDs here (`KP-n`) are referenced from `design.md` and `tasks.md`.

## Glossary

- **Project** — a local directory explicitly approved by the user that contains `kiroproof.config.json`.
- **Requirement** — a statement of expected behavior with an ID, category, priority and source.
- **Test** — an ordered list of declarative browser steps linked to exactly one requirement.
- **Run** — one execution of a selection of tests, identified by a unique run ID.
- **Evidence** — a file or record produced during a run (screenshot, trace, log, console capture, a11y result).
- **Repair attempt** — an agent-reported record that a fix was proposed for a failing test.

## Requirements

### Requirement 1: Configuration

**User Story:** As a developer, I want a validated configuration file, so that I get clear errors instead of confusing runtime failures.

#### Acceptance Criteria

1. WHEN a project is loaded THE SYSTEM SHALL validate `kiroproof.config.json` against a Zod schema and report every issue with its JSON path.
2. IF the configuration contains duplicate requirement or test IDs THEN THE SYSTEM SHALL reject it and name the duplicates.
3. IF a step navigates to an origin other than `baseURL` (or an explicitly allowed origin) THEN THE SYSTEM SHALL reject the configuration.
4. THE SYSTEM SHALL NOT evaluate JavaScript contained in configuration files.
5. WHEN `kiroproof init` runs THE SYSTEM SHALL show the files it will create and SHALL NOT overwrite an existing configuration.

### Requirement 2: Requirement analysis

**User Story:** As a developer, I want my written requirements imported and checked for testability, so that I know what is and is not being verified.

#### Acceptance Criteria

1. WHEN a Markdown file in the KiroProof format (`## REQ-001: Title`) is imported THE SYSTEM SHALL produce normalized requirements with source file and line.
2. WHEN a Kiro spec `requirements.md` (`### Requirement N: Title` with numbered acceptance criteria) is imported THE SYSTEM SHALL produce one requirement per section with its acceptance criteria.
3. WHEN a JSON requirements file is imported THE SYSTEM SHALL validate it with the same schema as inline requirements.
4. WHEN a requirement uses unmeasurable language (e.g. "fast", "user-friendly") without a number THE SYSTEM SHALL flag it as ambiguous and explain what is missing.
5. WHEN suggested test scenarios are generated THE SYSTEM SHALL label them as suggestions and SHALL NOT execute them until the user accepts them into the configuration.
6. THE SYSTEM SHALL work without any AI API key.

### Requirement 3: Verification engine

**User Story:** As a developer, I want my requirements executed against the running app, so that I know whether they actually work.

#### Acceptance Criteria

1. WHEN a run starts THE SYSTEM SHALL create a unique run ID and an isolated Chromium browser context per test.
2. THE SYSTEM SHALL support the actions: navigate, click, fill, select, check, uncheck, hover, press, reload, clearStorage, waitForVisible, waitForHidden, expectVisible, expectHidden, expectText, expectURL, expectValue, expectChecked, expectTitle, expectCount, screenshot, checkAccessibility.
3. WHEN a step fails THE SYSTEM SHALL record the failed step, the expected and the observed value, the error message, the page URL, and a screenshot, and SHALL stop that test only.
4. THE SYSTEM SHALL report each test as exactly one of passed, failed, skipped, error, not-run, and SHALL NEVER count skipped or not-run tests as passed.
5. IF the base URL is unreachable THEN THE SYSTEM SHALL end the run with status `error`, mark tests `not-run`, and suggest starting the application.
6. IF the Chromium browser is not installed THEN THE SYSTEM SHALL report `BROWSER_MISSING` with the install command.
7. WHEN a run is cancelled THE SYSTEM SHALL close the browser, mark unfinished tests `not-run`, and record status `cancelled`.
8. WHERE retries are configured THE SYSTEM SHALL retry only transient failures (timeouts, network errors) and SHALL report every attempt separately and flag the test as flaky.

### Requirement 4: Evidence

**User Story:** As a developer, I want concrete evidence for every result, so that I can trust and reproduce it.

#### Acceptance Criteria

1. THE SYSTEM SHALL store each run under `.kiroproof/runs/<RUN-ID>/` with `report.json`, `summary.json`, `report.html`, `screenshots/`, `traces/` and `logs/`.
2. THE SYSTEM SHALL associate every evidence item with run ID, test ID, timestamp, relative path and content type.
3. THE SYSTEM SHALL record browser console errors, uncaught page errors and failed network requests without headers, cookies or request bodies.
4. THE SYSTEM SHALL redact secret-looking values from logs and reports and mask password inputs in screenshots.
5. THE SYSTEM SHALL describe the scope of each check (what it does and does not prove).
6. WHEN reports are read THE SYSTEM SHALL tolerate missing or corrupted files and report them instead of crashing.
7. THE SYSTEM SHALL let users delete old runs (retention) after confirmation.

### Requirement 5: Reports

#### Acceptance Criteria

1. WHEN a run finishes THE SYSTEM SHALL write `report.json` atomically and a self-contained `report.html`.
2. THE HTML report SHALL include project, run ID, timestamp, status, requirement and test summaries, failed steps, errors, screenshots and safe environment details.

### Requirement 6: CLI

#### Acceptance Criteria

1. THE SYSTEM SHALL provide `kiroproof init | verify | report | requirements | history | compare | doctor | serve | mcp`.
2. WHEN `verify` finishes THE SYSTEM SHALL exit 0 on pass, 1 on failed tests, 2 on configuration/usage errors and 3 on run errors.
3. THE CLI SHALL support non-interactive use and a `--json` output mode.

### Requirement 7: MCP integration

#### Acceptance Criteria

1. THE SYSTEM SHALL expose a stdio MCP server built with the official TypeScript SDK.
2. THE SYSTEM SHALL provide the tools `run_verification`, `get_latest_report`, `get_test_details`, `get_failure_evidence`, `list_requirements`, `get_project_status`, `compare_runs`, `record_repair_attempt`.
3. IF a tool receives a project path that is not approved THEN THE SYSTEM SHALL return a structured error and SHALL NOT read it.
4. THE MCP server SHALL NOT execute shell commands or arbitrary code and SHALL NOT return environment variables.
5. WHEN `get_failure_evidence` is called for a failed test THE SYSTEM SHALL return the failure, reproduction steps and the failure screenshot as image content.
6. THE SYSTEM SHALL NEVER mark a repair successful unless a later run shows the test passing.

### Requirement 8: Dashboard

#### Acceptance Criteria

1. THE dashboard SHALL provide Overview, Requirements, Verification, Evidence, History, Integrations and Settings pages, all backed by real API data.
2. WHEN the user starts a run THE dashboard SHALL show progress derived from real execution events (Server-Sent Events) and allow cancellation.
3. THE dashboard SHALL distinguish the current run, the last completed run and historical statistics.
4. WHEN two runs are compared THE SYSTEM SHALL list newly passing, newly failing, unchanged, added and removed tests and SHALL warn if the configurations differ.
5. THE dashboard SHALL NOT claim Kiro is connected unless an MCP tool call has actually been recorded.
6. THE dashboard SHALL be keyboard navigable and SHALL not rely on color alone for status.

### Requirement 9: Local security

#### Acceptance Criteria

1. THE API server SHALL bind to 127.0.0.1 by default and reject requests whose Host header is not a loopback name.
2. THE API server SHALL reject state-changing requests from foreign Origins and requests that are not `application/json`.
3. THE SYSTEM SHALL only access approved project directories and SHALL reject path traversal and symlink escapes.

### Requirement 10: Demonstration application

#### Acceptance Criteria

1. THE repository SHALL include a Student Assignment Dashboard example with create, edit, filter, complete, persistence, validation, overdue and invalid-date behavior.
2. THE repository SHALL include an intentionally broken, clearly labeled variant that KiroProof detects with real failures.
3. WHEN the bug is fixed THE SYSTEM SHALL show the same tests passing in a subsequent run and record both runs in history.

### Requirement 11: Acceptance-criteria traceability

**User Story:** As a developer using Kiro specs, I want to see which individual acceptance criteria are proven by passing tests, so that a requirement cannot look complete when some of its criteria were never checked.

#### Acceptance Criteria

1. WHEN a test declares `criteria` numbers THE SYSTEM SHALL link the test to those 1-based acceptance criteria of its requirement.
2. THE SYSTEM SHALL report each criterion as verified only if every covering test executed and passed in the run.
3. IF no test covers a criterion THEN THE SYSTEM SHALL report it as untested regardless of the requirement's other results.
4. IF a test references a criterion number that does not exist THEN THE SYSTEM SHALL report a warning.
5. WHEN a project contains `.kiro/specs/*/requirements.md` files THE dashboard SHALL offer them for import.

### Requirement 12: Continuous integration output

**User Story:** As a team lead, I want verification results in my CI system, so that regressions in requirements block a merge.

#### Acceptance Criteria

1. WHEN `verify --junit <file>` is used THE CLI SHALL write JUnit XML in which skipped and not-run tests are reported as skipped, never as passed.
2. WHEN `report --markdown` is used THE CLI SHALL print a Markdown summary with failures and per-requirement criteria counts, escaping user-controlled text.
3. THE repository CI SHALL fail if the intentionally broken example does not fail on exactly its expected tests.
