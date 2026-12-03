---
inclusion: always
---
# Security rules (non-negotiable)

1. Servers bind `127.0.0.1`. Reject non-loopback `Host` headers and foreign `Origin`s. Mutating routes require JSON bodies.
2. Only approved project directories are readable. Resolve every user-supplied path with `resolveInside()`; reject `..`, absolute escapes and symlinks that leave the root.
3. No arbitrary code: configs are declarative; MCP tools never spawn shells or evaluate code.
4. Never return or log environment variables, `.env` content, cookies, auth headers or request bodies.
5. Redact secret-looking strings with `redact()` before writing logs/reports; mask `input[type=password]` in screenshots.
6. Test credentials come from `KIROPROOF_*` env vars via `{ "env": "…" }` and are always shown as `••••`.
7. Browser runs use fresh isolated contexts; navigation outside `baseURL`/`allowedOrigins` is rejected at config validation.
8. Destructive tests (`"destructive": true`) are skipped unless `allowDestructive` is set in the config — and reported as skipped.
9. Add a security test for every new input surface (path, MCP argument, API parameter).
