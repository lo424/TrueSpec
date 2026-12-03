# Security

KiroProof drives a real browser on your machine and reads project folders, so it is designed to stay local and least-privileged.

## Boundaries

| Area | Protection |
|---|---|
| Network exposure | `kiroproof serve` binds `127.0.0.1` and refuses non-loopback hosts. |
| DNS rebinding / CSRF | Requests with a non-loopback `Host` or a foreign `Origin` are rejected (403). State-changing routes require `Content-Type: application/json` (415 otherwise), which HTML forms cannot send. |
| Filesystem | Only *approved* project folders (opened in the dashboard or passed with `--project`) are accessible. Every user-supplied path goes through `resolveInside()`, which rejects `..`, absolute paths, drive letters, null bytes and symlinks that resolve outside the root. Run IDs must match `RUN-YYYYMMDD-HHMMSS-xxxx`. Filesystem roots cannot be approved. |
| Code execution | Configs are declarative and validated with Zod (strict objects — unknown fields fail). There is no `evaluate` action. The MCP server never spawns shells. |
| Browser | A fresh browser context per test (no personal profile, downloads disabled, service workers blocked). Main-frame navigation outside `baseURL`/`allowedOrigins` is blocked at validation time and at runtime. |
| Destructive tests | Tests marked `"destructive": true` are **skipped** unless the config sets `"allowDestructive": true`. |
| Secrets | Fill values can come only from `KIROPROOF_*` environment variables (`{ "env": "KIROPROOF_PASSWORD" }`) and are always shown as `••••••`. Password inputs are masked in screenshots. Logs, console text, URLs and reports pass through `redact()` (bearer tokens, JWTs, common key prefixes, `password=`/`token=`-style pairs). Network evidence records method, URL (sensitive query parameters redacted) and status only — never headers, cookies or bodies. Playwright traces are disabled for tests that type secrets. |
| MCP | All tool inputs are Zod-validated. Unapproved projects return `PROJECT_NOT_APPROVED` without being read. Environment variables are never returned. |
| Evidence files | Served with `X-Content-Type-Options: nosniff`; `report.html` is served with a CSP of `default-src 'none'`. |

## Handling test credentials

1. Use a dedicated test account in a non-production environment.
2. Export it as `KIROPROOF_TEST_USER` / `KIROPROOF_TEST_PASSWORD` in the shell that runs KiroProof.
3. Reference it with `{ "env": "KIROPROOF_TEST_PASSWORD" }`. Never put real credentials in `kiroproof.config.json`.

## Known limitations

- Redaction is pattern-based; unusual secret formats can slip through. Treat run directories as sensitive and keep `.kiroproof/runs/` out of git (the generated `.kiroproof/.gitignore` does this).
- Screenshots capture whatever your app renders. Use test data.
- The dashboard has no authentication; it relies on loopback binding. Other local users/processes on the same machine can reach it.

## Reporting a vulnerability

Please open a private security advisory on the repository (GitHub → Security → Report a vulnerability) rather than a public issue.
