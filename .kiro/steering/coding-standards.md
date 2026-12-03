---
inclusion: fileMatch
fileMatchPattern: ["**/*.ts", "**/*.tsx"]
---
# Coding standards

- TypeScript `strict` everywhere, ESM (`"type": "module"`, `NodeNext`), relative imports end in `.js`.
- No `any` without a comment explaining why; prefer `unknown` + Zod parsing at boundaries.
- Names: `camelCase` functions/vars, `PascalCase` types/components, `SCREAMING_SNAKE` error codes, kebab-case files.
- Errors: throw `KiroProofError(code, message, hint)` for expected failures; never show a raw stack as the only message.
- Never swallow errors silently — record them in the run log or return them.
- Keep functions small; one responsibility per module. Avoid adding a dependency when <30 lines of code would do.
- Public functions get a one-line doc comment saying *what it guarantees*, not how.
- UI: components in `apps/dashboard/src/components`, pages in `src/pages`, API calls only through `src/lib/api.ts`.

## Windows shell
The terminal is Windows PowerShell with script execution restricted: `npm`/`npx` fail with "npm.ps1 is not digitally signed". Always call `npm.cmd` and `npx.cmd` (e.g. `npm.cmd test`, `npx.cmd vitest run tests/unit`). Do not use `&&`; use `;` between commands.
