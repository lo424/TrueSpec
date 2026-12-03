---
inclusion: always
---
# Product: KiroProof

**Tagline:** Don't trust generated code. Verify it.

KiroProof connects requirements → executable browser checks → recorded evidence, and hands that evidence
to Kiro over MCP so an agent can fix failures and prove the fix by re-running verification.

## Who it serves
Developers using AI coding agents (Kiro first), small teams, students, indie hackers, OSS maintainers.
Assume the user may not know testing frameworks: explain results in plain language, keep technical depth one click away.

## Principles (apply to every change)
1. **Evidence over opinion.** Pass/fail comes only from executed checks. Never infer status from an LLM, a build, or a screenshot alone.
2. **Honest statuses.** `skipped` and `not-run` are never `passed`. Coverage is never "proof the app is correct".
3. **Scope every claim.** Each check states what it proves and what it does not.
4. **Local-first and free.** No account, cloud, database or AI key is needed for core features.
5. **Never silently modify a project.** Show what will change, then require confirmation (`--yes` / dialog).
6. **KiroProof verifies; Kiro repairs.** The engine never edits user source code.

## Terminology
Project · Requirement (`REQ-001`) · Test (`TEST-001`) · Step · Run (`RUN-20261202-101500-ab12`) · Evidence · Repair attempt.
Statuses — tests: passed / failed / skipped / error / not-run; requirements: verified / failed / not-run / untested.

## Out of scope for the MVP
Cross-browser claims (Chromium only), arbitrary JS in configs, LLM-decided results, cloud sync, auth/multi-user,
automatic code repair inside KiroProof, visual regression.
