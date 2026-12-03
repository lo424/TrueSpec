# Getting started

## Prerequisites
- Node.js 20.19+ (22 LTS recommended) and npm
- ~200 MB for Playwright's Chromium

## Install
```bash
npm install
npm run setup                    # = npx playwright install chromium && npm run build
npm run kiroproof -- doctor      # checks Node, Chromium, state dir, dashboard build
```

## Try it on the example
```bash
npm run demo           # example app on :4400 + dashboard on :4317, Ctrl+C stops both
```
(Or run them separately: `npm run example` and `npm start`.)
1. Click **Open example project**.
2. Click **Run verification** — watch tests complete live. All 11 pass.
3. `npm run demo:break` — installs an intentionally broken `store.js`.
4. Run again — 3 tests fail. Open **Evidence** to see the failure screenshots, expected vs actual and reproduction steps.
5. Fix with Kiro over MCP ([mcp-integration.md](mcp-integration.md)) or `npm run demo:fix`.
6. Run again — all pass. **History → Compare** shows the 3 newly passing tests.

## Use it on your own project
1. Start your app (e.g. `npm run dev` → `http://localhost:3000`).
2. In the dashboard, paste your project folder path → **Open project** → **Create these files** (or `kiroproof init -p ./my-app --base-url http://localhost:3000 --yes`).
3. Add requirements and tests ([configuration.md](configuration.md)). Prefer `role`/`label`/`testId` locators.
4. Run verification from the dashboard, the CLI (`kiroproof verify -p ./my-app`) or Kiro.

Run evidence is written to `<project>/.kiroproof/runs/` and ignored by git through `.kiroproof/.gitignore`.
