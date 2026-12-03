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

Every step accepts `description` and `timeout`.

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
