# Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `APP_UNREACHABLE` | Your app isn't running at `baseURL`. Start it, or fix `baseURL`. Tests are marked *not run*, never passed. |
| `BROWSER_MISSING` | `npx playwright install chromium` |
| `CONFIG_INVALID` | The message lists each issue with its JSON path, e.g. `requirements[2].tests[0].steps[3].path: Navigation to https://… is outside baseURL`. |
| `TEST_NOT_FOUND` with `--test` | The ID isn't in the config; the hint lists valid IDs. |
| Step fails with "multiple elements matched" | Actions are strict. Use a more specific locator (`{ "role": "button", "name": "Save" }`, `exact: true`, or a `testId`). |
| `expectVisible` fails but you can see the element | Check the screenshot — the element may be hidden/covered, or text differs (whitespace is normalized; matching is substring unless `exact`). |
| Dashboard shows "Cannot reach the KiroProof server" | `kiroproof serve` stopped. Restart with `npm start`. |
| Dashboard blank after rebuilding | Hard-refresh the browser (assets are content-hashed). |
| Port 4317 in use | `kiroproof serve --port 4318` |
| Kiro doesn't list KiroProof tools | Use absolute paths in `mcp.json`; open Kiro's MCP logs; run the `mcp` command manually — it must print "ready on stdio" to stderr. |
| `PROJECT_NOT_APPROVED` from MCP | Pass the folder with `--project`, or open it once in the dashboard. |
| Run stuck | Cancel from the dashboard or Ctrl+C in the CLI; the browser is closed and unfinished tests become *not run*. |
| Old evidence missing | Retention keeps the newest `evidence.retainRuns` runs (default 50). |
| Corrupted report in History | Delete the run; other runs are unaffected. |
