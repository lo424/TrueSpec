import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const procs: ChildProcess[] = [];
let dashboard = '';
let projectDir = '';

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });

async function waitFor(url: string) {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`${url} did not start`);
}

test.beforeAll(async () => {
  const appPort = await freePort();
  const dashPort = await freePort();
  projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-e2e-app-'));
  const src = path.join(repoRoot, 'examples', 'student-dashboard');
  fs.cpSync(src, projectDir, { recursive: true, filter: (s) => !s.includes(`${path.sep}.kiroproof${path.sep}runs`) });
  fs.copyFileSync(path.join(projectDir, 'demo', 'store.buggy.js'), path.join(projectDir, 'public', 'js', 'store.js'));
  const cfgFile = path.join(projectDir, 'kiroproof.config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  cfg.baseURL = `http://localhost:${appPort}`;
  fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-e2e-home-'));
  procs.push(spawn(process.execPath, [path.join(projectDir, 'server.mjs')], { env: { ...process.env, PORT: String(appPort) }, stdio: 'ignore' }));
  procs.push(spawn(process.execPath, [path.join(repoRoot, 'packages', 'cli', 'dist', 'index.js'), 'serve', '--port', String(dashPort)], { env: { ...process.env, KIROPROOF_HOME: home }, stdio: 'ignore' }));
  dashboard = `http://localhost:${dashPort}`;
  await waitFor(`http://localhost:${appPort}/`);
  await waitFor(`${dashboard}/api/health`);
});

test.afterAll(() => procs.forEach((p) => p.kill()));

test('first run → failure evidence → fix → passing rerun → history comparison', async ({ page }) => {
  await page.goto(dashboard);
  await expect(page.getByRole('heading', { name: /Don’t trust generated code/ })).toBeVisible();

  // Open project by path.
  await page.getByLabel('Project folder').fill(projectDir);
  await page.getByRole('button', { name: 'Open project' }).click();
  await expect(page.getByRole('heading', { name: 'Student Assignment Dashboard' })).toBeVisible();
  await expect(page.getByText('Not verified yet')).toBeVisible();

  // Requirements page reflects the config + imported ambiguous requirement.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Requirements' }).click();
  await expect(page.getByRole('row', { name: /REQ-010.*Responsiveness.*TEST-013/ })).toBeVisible();

  // Start a run from the Overview and watch real progress.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Overview' }).click();
  await page.getByRole('button', { name: 'Run verification' }).click();
  await expect(page).toHaveURL(/\/verification/);
  await expect(page.getByRole('progressbar', { name: 'Run progress' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Cancel run/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run verification' })).toBeVisible({ timeout: 90_000 });

  // Failed test is selected with expected vs actual.
  await expect(page.getByText('Failed at step 6')).toBeVisible();
  await page.getByRole('button', { name: /TEST-007/ }).click();
  await expect(page.getByText('no matching element on the page').first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Assignment survives a page refresh' })).toBeVisible();

  // Passed test detail.
  await page.getByRole('button', { name: /TEST-001/ }).click();
  await expect(page.getByRole('heading', { name: 'Create a valid assignment' })).toBeVisible();

  // Evidence viewer opens a real screenshot.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Evidence' }).click();
  await page.getByRole('button', { name: /TEST-007/ }).first().click();
  await page.getByRole('button', { name: /Page at failure/ }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('img')).toBeVisible();
  expect(await dialog.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(100);
  await page.keyboard.press('Escape');

  // Fix the bug (as Kiro would), then rerun.
  fs.copyFileSync(path.join(projectDir, 'demo', 'store.reference.js'), path.join(projectDir, 'public', 'js', 'store.js'));
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Overview' }).click();
  await page.getByRole('button', { name: 'Run verification' }).click();
  // Starting a run from the Overview moves to Verification; wait for that before going back.
  await expect(page).toHaveURL(/\/verification/);
  await expect(page.getByRole('button', { name: 'Run verification' })).toBeVisible({ timeout: 90_000 });
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Overview' }).click();
  await expect(page.getByText('All tests passed')).toBeVisible();

  // History shows both runs; compare them.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'History' }).click();
  const boxes = page.getByRole('checkbox', { name: /Select RUN-/ });
  await expect(boxes).toHaveCount(2);
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await page.getByRole('button', { name: /Compare selected/ }).click();
  await expect(page.getByRole('heading', { name: 'Newly passing (3)' })).toBeVisible();

  // Open a historical report.
  await page.getByRole('link', { name: /RUN-/ }).last().click();
  await expect(page.getByText('Failed', { exact: true }).first()).toBeVisible();
});

test('keyboard navigation and mobile layout', async ({ page }) => {
  await page.goto(dashboard);
  // Independent of the previous test: open the project if this worker starts on the welcome screen.
  if (await page.getByLabel('Project folder').isVisible()) {
    await page.getByLabel('Project folder').fill(projectDir);
    await page.getByRole('button', { name: 'Open project' }).click();
  }
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await page.keyboard.press('Alt+4');
  await expect(page).toHaveURL(/\/verification/);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
