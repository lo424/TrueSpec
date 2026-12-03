# How Kiro was used to build KiroProof

> **Template.** Fill in each section with what actually happened. Leave out anything you didn't do.
> Judges are asked to evaluate depth of Kiro usage; specific, verifiable details (file names, hook output, run IDs) beat claims.

## Tools used
- Kiro IDE (version: ____)
- Other assistants: parts of the initial implementation were written with Claude Code before the Kiro work started. Describe this honestly, e.g. which packages were scaffolded outside Kiro and what Kiro then did.

## Spec-driven development
- Spec: `.kiro/specs/kiroproof-mvp/` (requirements in EARS form, KP-1…KP-10; design; tasks).
- How `tasks.md` was produced, what Kiro changed in the requirements/design: ____
- Task(s) Kiro executed from the spec: ____ (commit hashes: ____)
- Spec vs. vibe coding, in your experience: ____

## Steering
- Files: `product.md` (always), `architecture.md` (always), `security.md` (always), `testing.md` (always), `coding-standards.md` (fileMatch `*.ts,*.tsx`), `design-system.md` (fileMatch dashboard/report).
- A concrete moment where steering changed Kiro's output: ____

## Agent hooks
| Hook | Trigger | What it did in practice |
|---|---|---|
| typecheck-changed-package | PostFileSave on `packages/**/*.ts` | ____ |
| engine-tests-on-engine-change | PostFileSave on engine source | ____ |
| mcp-tests-on-mcp-change | PostFileSave on MCP source | ____ |
| core-unit-tests | PostFileSave on core source | ____ |
| acceptance-criteria-check | PreTaskExec | ____ |
| verify-after-task | PostTaskExec | ____ |
| kiroproof-reverify-on-stop | Stop | ____ |

## Custom agents
`verification-engineer`, `security-reviewer`, `ux-reviewer` (`.kiro/agents/`). Which you ran and what they found: ____

## MCP
KiroProof itself is an MCP server, and Kiro used it on its own project:
- Tool calls observed: ____ (dashboard → Integrations → Recent MCP activity)
- Repair loop: failing run `RUN-____` → Kiro's fix (`git diff`: ____) → passing run `RUN-____`.
- What MCP made possible: Kiro sees *real* failure evidence, including the screenshot, instead of guessing from the code, and can't claim success without a passing run.

## Property-based testing
- Properties: ____  · Issues found: ____

## Kiro powers
- ____ (or "not used")
