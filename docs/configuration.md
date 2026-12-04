# Configuration (`kiroproof.config.json`)

The schema is defined in Zod (`packages/core/src/schema.ts`) and exported as JSON Schema in `schemas/kiroproof.config.schema.json` for editor autocompletion. Unknown fields are rejected.

## Top level
| Field | Default | Notes |
|---|---|---|
| `name` | — | Display name |
| `baseURL` | — | http(s) URL of the running app. Navigation is restricted to this origin. |
| `allowedOrigins` | `[]` | Extra origins tests may navigate to |
| `requirementSources` | `[]` | Files (relative to the project) to import requirements from |
| `browser` | `{ name: "chromium", headless: true, viewport: 1280×800 }` | Only Chromium is supported |
| `timeouts` | `{ step: 5000, test: 60000, navigation: 15000 }` | Milliseconds |
| `evidence` | `{ screenshots: "on-failure", trace: "on-failure", retainRuns: 50 }` | `always` / `on-failure` / `off` |
| `retries` | `0` | 0–3; only transient failures (network/browser) are retried, each attempt is reported |
| `allowDestructive` | `false` | Tests with `"destructive": true` are skipped unless this is true |
| `requirements` | `[]` | See below |

## Requirement
`id` (letters, digits, `-`, `_`), `title`, `description`, `category` (`functional`, `navigation`, `persistence`, `validation`, `accessibility`, `error-handling`, `security`), `priority` (`critical`, `high`, `medium`, `low`), `acceptanceCriteria[]`, `tests[]`.

## Test
`id`, `name`, `description?`, `expected?` (shown in reports), `skip?` (`true` or a reason), `criteria?`, `destructive?`, `steps[]` (1–200).

### Acceptance-criteria traceability (`criteria`)
A test can say which of its requirement's acceptance criteria it provides evidence for, using 1-based numbers in the order they appear (in the config or in the imported `requirements.md`, including Kiro EARS specs):

```json
{ "id": "TEST-003", "name": "Reject a whitespace-only title", "criteria": [2], "steps": [ … ] }
```

Each criterion then gets its own status: **verified** (every covering test passed), **failed**, **not run**, or **no test**. A criterion no test claims is always "no test", even if the requirement's other tests pass. That way a requirement can't look fully proven when half of it was never checked. The dashboard, `kiroproof requirements`, the HTML report, the Markdown summary and the MCP `list_requirements` tool all show it. A number that doesn't match a criterion is reported as a warning.

## Locators (`target`)
Prefer structured locators — they follow accessible names, not markup:
```json
{ "role": "button", "name": "Save" }
{ "label": "Email", "exact": true }
{ "testId": "assignment-item" }
{ "text": "Welcome back" }
{ "placeholder": "Search" }
"#css-selector"            // any Playwright selector string
```
Actions (click, fill, …) are strict: if several elements match, the step fails and says so. Assertions pass if *any* match satisfies them.

## Steps
| Action | Fields |
|---|---|
| `navigate` | `path` (relative or same-origin URL) |
| `reload`, `clearStorage` | — |
| `click`, `check`, `uncheck`, `hover` | `target` |
| `fill` | `target`, `value` (string or `{ "env": "KIROPROOF_…" }`) |
| `select` | `target`, `value` |
| `press` | `key`, optional `target` |
| `waitForVisible`, `waitForHidden`, `expectVisible`, `expectHidden` | `target` |
| `expectText` | `target`, `text`, `exact?` |
| `expectValue` | `target`, `value` |
| `expectChecked` | `target`, `checked` (default true) |
| `expectCount` | `target`, `count` |
| `expectURL` | `path` (exact pathname) or `contains` |
| `expectTitle` | `title`, `exact?` |
| `screenshot` | `name?`, `fullPage?` |
| `checkAccessibility` | `failOn?` (default `["serious","critical"]`), `include?` selector |
| `drag` | `target`, `from: {x, y}`, `to: {x, y}` (fractions 0–1 of the element's box), `steps?` — pointer drag, e.g. a swipe across a canvas |
| `expectAttribute` | `target`, `name`, then `value` (exact) or `present: true/false` — e.g. `aria-selected="true"`, `disabled` absent |
| `setViewport` | `width`, `height` — responsive layouts (applies to the rest of the test) |
| `request` | `method` (GET default, POST/PUT/PATCH/DELETE), `path` (must start with `/`; same origin as `baseURL`), `json?`, `expectStatus?` (default any 2xx), `expectBodyContains?` |
| `expectScreenshot` | `name`, optional `target` (element) or `fullPage`, `maxDiffRatio` (default 0.01), `threshold` (default 0.1) — visual regression against `.kiroproof/baselines/<browser>/<test>-<name>.png`. The first run **creates** the baseline and says so (nothing is compared); later runs fail on a larger change and save the current image and a red diff image as evidence. Accept intended changes with `kiroproof verify --update-baselines`; commit the baselines folder. |
| `expectPerformance` | at least one of `maxLoadMs`, `maxDomContentLoadedMs`, `maxLcpMs`, `maxCls` — measured with the browser's Performance APIs on the current page |

Every step accepts `description` and `timeout`. A step's `timeout` doubles as a time budget: `{ "action": "expectVisible", "target": { "text": "Saved" }, "timeout": 500 }` fails if the text takes longer than 500 ms.

**Security notes.** `request` cannot set headers (so no credentials in config) and cannot leave the application's origin; it reuses the test's browser cookies. `expectPerformance` and the automatic per-test performance readings run a fixed measurement script — never code from the config.

### Performance readings
Every test result records the browser's own readings for the page it ended on: load and DOMContentLoaded times, Largest Contentful Paint, Cumulative Layout Shift, transferred bytes and request count. Metrics the browser didn't report stay empty rather than being estimated. Local timings vary between runs; use `expectPerformance` to enforce a budget.

### Verification records
Each run stores the git commit and branch of the project (and whether the working tree had uncommitted changes), the KiroProof/Node/browser versions, the config hash, and a SHA-256 of `report.json` in `summary.json`. The dashboard shows whether a report still matches its fingerprint. This is a checksum that detects edits, not a cryptographic signature.

## Importing requirements
- **KiroProof Markdown**: `## REQ-001: Title`, optional `- Category: persistence`, `- Priority: high`, and `### Acceptance criteria` bullets.
- **Kiro spec**: `.kiro/specs/<feature>/requirements.md` — each `### Requirement N: Title` becomes `SPEC-N` with its numbered acceptance criteria.
- **JSON**: an array of requirements or `{ "requirements": [...] }`.

Imported requirements without tests show as **No tests**. A config requirement with the same ID is merged with the imported text. Unsupported documents are rejected rather than guessed.

## Credentials
```json
{ "action": "fill", "target": { "label": "Password" }, "value": { "env": "KIROPROOF_TEST_PASSWORD" } }
```
Only `KIROPROOF_*` variables can be read; values are masked everywhere and traces are disabled for that test.

### Browsers
`"browser": { "name": "chromium" | "firefox" | "webkit" }` (or `kiroproof verify --browser webkit`). Install engines with `npx playwright install firefox webkit`. Some metrics (e.g. LCP) are only reported by Chromium; missing values stay empty. Visual baselines are kept per engine.

### Notifications
```json
"notifications": { "webhookEnv": "KIROPROOF_WEBHOOK_URL", "on": ["failed", "error"] }
```
When a run ends in one of the listed statuses, KiroProof POSTs a summary to the URL in that environment variable (the URL itself never goes in the config). The body has a Slack/Teams/Discord-compatible `text` field plus a `kiroproof` object with the run ID, counts and failing tests. Only `https://` URLs (or `http://` on localhost) are used; a notification failure never changes the run result.

### Self-healing locator suggestions
When a step fails because its target matched nothing, the failure includes up to three `suggestedLocators`: similar elements found on the page (by accessible name, label or test ID) with a similarity score. They are shown in the dashboard and returned to Kiro over MCP. KiroProof never edits a test by itself — a renamed element might be intended, or might be the bug.

### AI-drafted tests (optional)
Set **one** key before starting the dashboard and a requirement gets a **Draft tests with …** button:

| Provider | Key | Model (override) |
|---|---|---|
| Google Gemini (free tier available) | `GEMINI_API_KEY` from Google AI Studio | `gemini-4-hydrogen` (`KIROPROOF_GEMINI_MODEL`) |
| Anthropic Claude | `ANTHROPIC_API_KEY` | `claude-opus-5-5` |

If both are set, Claude is used unless `KIROPROOF_AI_PROVIDER=gemini`. The button sends the requirement text and the app's visible button/label names (never code, results or credentials). **On Gemini's free tier, Google's terms allow it to use what you send to improve its products, and human reviewers may read it — don't use it for confidential specs; a billing-linked (paid) key doesn't have this.** Every proposed step is validated against this schema; invalid drafts are rejected with a reason, and valid ones are added as **skipped** tests tagged `ai-draft`. A model never decides pass or fail, and drafts don't count until a person reviews them and removes `skip`.
