/* global document, NodeFilter, requestAnimationFrame, addEventListener, MutationObserver -- browser-side code in addInitScript/evaluate */
// Records the browser scenes of the demo video with Playwright (real app, real runs — nothing staged).
// Usage: node scripts/record-demo.mjs <scene>     scenes: problem | verify | proof | integrations | evidence | halfsies
// Needs `npm run demo` running (example app :4400, dashboard :4317). Output: recordings/<scene>.webm
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const scene = process.argv[2];
const APP = 'http://localhost:4400';
const DASH = 'http://localhost:4317';
const W = 1280, H = 720; // recorded at 720p and upscaled to 1080p when editing, so text is large on YouTube
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'recordings');
const tmpDir = path.join(outDir, `.tmp-${scene}`);
fs.mkdirSync(tmpDir, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, recordVideo: { dir: tmpDir, size: { width: W, height: H } } });
// Visible cursor + click ripple (Playwright videos have no OS cursor).
await context.addInitScript(() => {
  const install = () => {
    if (document.getElementById('__cursor')) return;
    const c = document.createElement('div');
    c.id = '__cursor';
    c.style.cssText = 'position:fixed;left:-50px;top:-50px;width:22px;height:22px;z-index:2147483647;pointer-events:none;transition:left .03s linear,top .03s linear';
    c.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M3 2l7 19 2.5-7.5L20 11z" fill="#fff" stroke="#000" stroke-width="1.5" stroke-linejoin="round"/></svg>';
    document.documentElement.appendChild(c);
    addEventListener('mousemove', (e) => { c.style.left = e.clientX - 3 + 'px'; c.style.top = e.clientY - 2 + 'px'; }, true);
    addEventListener('mousedown', (e) => {
      const r = document.createElement('div');
      r.style.cssText = `position:fixed;left:${e.clientX - 18}px;top:${e.clientY - 18}px;width:36px;height:36px;border-radius:50%;border:3px solid #a78bfa;z-index:2147483646;pointer-events:none;transition:transform .4s,opacity .4s`;
      document.documentElement.appendChild(r);
      requestAnimationFrame(() => { r.style.transform = 'scale(1.8)'; r.style.opacity = '0'; });
      setTimeout(() => r.remove(), 450);
    }, true);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
});
// Never show the machine's user name / folder layout in a published video.
const variants = (p) => [p.replace(/\\/g, '\\\\'), p, p.replace(/\\/g, '/')];
const pairs = [...variants(root).map((v) => [v, '~/truespec']), ...variants(os.homedir()).map((v) => [v, '~'])];
await context.addInitScript((pairs) => {
  const fix = (t) => { for (const [a, b] of pairs) t = t.split(a).join(b); return t; };
  const scrub = (node) => {
    const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) { const t = fix(n.nodeValue); if (t !== n.nodeValue) n.nodeValue = t; }
    if (node.querySelectorAll) for (const el of node.querySelectorAll('[title]')) el.setAttribute('title', fix(el.getAttribute('title')));
  };
  const start = () => { scrub(document.body); new MutationObserver((ms) => { for (const m of ms) { if (m.type === 'characterData') { const t = fix(m.target.nodeValue); if (t !== m.target.nodeValue) m.target.nodeValue = t; } else for (const n of m.addedNodes) { if (n.nodeType === 3) n.nodeValue = fix(n.nodeValue); else if (n.nodeType === 1) scrub(n); } } }).observe(document.body, { childList: true, subtree: true, characterData: true }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
}, pairs);
const page = await context.newPage();
const pause = (ms) => page.waitForTimeout(ms);
async function moveTo(locator) {
  await locator.scrollIntoViewIfNeeded();
  const b = await locator.boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y, { steps: 18 });
  await pause(250);
}
async function click(locator) { await moveTo(locator); await locator.click(); await pause(500); }
async function type(locator, text) { await click(locator); await locator.pressSequentially(text, { delay: 45 }); await pause(300); }
async function scroll(dy) { for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, dy / 10); await pause(40); } await pause(400); }
const nav = (name) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name });

async function openExampleProject() {
  await page.goto(DASH);
  // Make sure the example (not another registered project) is the active one.
  await page.evaluate(async () => {
    const st = await fetch('/api/state').then((r) => r.json());
    const ex = st.projects.find((p) => /student-dashboard[\\/]*$/.test(p.path));
    if (ex && st.activeProjectId !== ex.id) await fetch(`/api/projects/${ex.id}/activate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  });
  await page.goto(DASH);
  await pause(1200);
  const navVisible = await page.getByRole('navigation', { name: 'Main' }).isVisible().catch(() => false);
  if (!navVisible) {
    const btn = page.getByRole('button', { name: 'Open example project' });
    if (await btn.isVisible().catch(() => false)) await click(btn);
    else await click(page.getByRole('button', { name: /student-dashboard|Student Assignment/ }).first());
  }
  await page.getByRole('navigation', { name: 'Main' }).waitFor();
  await pause(1500);
}

if (scene === 'problem') {
  // "AI made this look done": add an assignment, refresh, it's gone.
  await page.goto(APP);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await pause(1500);
  await type(page.getByLabel('Title', { exact: true }), 'Genetics Worksheet');
  await moveTo(page.getByLabel('Course', { exact: true }));
  await page.getByLabel('Course', { exact: true }).selectOption('Biology');
  await pause(400);
  await click(page.getByLabel('Due date', { exact: true }));
  await page.keyboard.type('01202030', { delay: 80 });
  await pause(400);
  await click(page.getByRole('button', { name: 'Add assignment' }));
  await pause(2000);
  await page.reload();
  await pause(3000);
} else if (scene === 'verify') {
  await openExampleProject();
  await pause(1500);
  await click(nav('Requirements'));
  await pause(2200);
  await click(nav('Traceability'));
  await pause(1800);
  await scroll(600);
  await pause(1800);
  await click(nav('Overview'));
  await pause(800);
  await click(page.getByRole('button', { name: 'Run verification' }).first());
  await page.waitForURL(/\/verification/, { timeout: 30_000 }).catch(() => {});
  await page.getByRole('button', { name: 'Run verification' }).waitFor({ timeout: 180_000 });
  await pause(2500);
  await click(page.getByRole('button', { name: /TEST-007/ }).first());
  await pause(2500);
  await scroll(500);
  await pause(2500);
  await scroll(600);
  await pause(2500);
} else if (scene === 'proof') {
  // The real before/after of Kiro's repair loop (run IDs passed in), then today's state.
  const [base, head] = [process.argv[3], process.argv[4]];
  await openExampleProject();
  await pause(2500);
  if (base && head) {
    await page.goto(`${DASH}/history?base=${base}&head=${head}`);
    await page.getByText(/Newly passing/).first().waitFor({ timeout: 15_000 });
    await pause(3000);
    const repair = page.getByText(/Repair loop/i).first();
    await moveTo(repair);
    await pause(3000);
  }
  await click(nav('Traceability'));
  await pause(3000);
} else if (scene === 'integrations') {
  await openExampleProject();
  await click(nav('Integrations'));
  await pause(3500);
  await scroll(500);
  await pause(3000);
  await scroll(700);
  await pause(3000);
} else if (scene === 'evidence') {
  // Evidence of a stored failing run (run ID passed in).
  await openExampleProject();
  await page.goto(`${DASH}/evidence?run=${process.argv[3]}&test=TEST-007`);
  await page.getByText('Tests in this run').first().waitFor({ timeout: 15_000 });
  await pause(2500);
  await scroll(700);
  await pause(1500);
  await scroll(900);
  await pause(1500);
  const shot = page.getByRole('button', { name: /Page at failure/ }).last();
  await click(shot);
  await pause(3500);
  await page.keyboard.press('ArrowRight');
  await pause(2500);
  await page.keyboard.press('Escape');
  await pause(800);
} else if (scene === 'halfsies') {
  // A second, unrelated app: a canvas game tested with drag gestures.
  await page.goto(DASH);
  await page.evaluate(async () => {
    const st = await fetch('/api/state').then((r) => r.json());
    const h = st.projects.find((p) => p.name === 'Halfsies');
    if (h) await fetch(`/api/projects/${h.id}/activate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  });
  await page.goto(DASH);
  await pause(3000);
  await click(nav('Traceability'));
  await pause(2500);
  await scroll(500);
  await pause(2500);
  await page.goto(`${DASH}/verification?test=TEST-008`);
  await page.getByText(/Swipe across the board/).first().waitFor({ timeout: 15_000 });
  await pause(3500);
  // Put the example project back as the active one.
  await page.evaluate(async () => {
    const st = await fetch('/api/state').then((r) => r.json());
    const ex = st.projects.find((p) => /student-dashboard[\\/]*$/.test(p.path));
    if (ex) await fetch(`/api/projects/${ex.id}/activate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  });
} else if (scene === 'game') {
  // The same drag gesture TrueSpec uses in its Halfsies test, performed visibly on the real game.
  await page.goto('http://localhost:4500/');
  await pause(1500);
  await click(page.getByRole('tab', { name: 'Halves' }));
  await pause(800);
  const cv = page.locator('#cv');
  const box = await cv.boundingBox();
  await page.mouse.move(box.x + box.width * 0.05, box.y + box.height * 0.5, { steps: 10 });
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.95, box.y + box.height * 0.5, { steps: 45 });
  await page.mouse.up();
  await pause(1200);
  await click(page.getByRole('button', { name: 'Slice', exact: true }));
  await page.locator('#result').waitFor({ timeout: 10_000 });
  await pause(3000);
} else if (scene === 'extras') {
  // Requirement detail (testability, criteria, linked tests), then the audit log.
  await openExampleProject();
  await page.goto(`${DASH}/requirements?req=REQ-008`);
  await page.getByText('Testability').first().waitFor({ timeout: 15_000 });
  await pause(2200);
  await scroll(500);
  await pause(1800);
  await page.keyboard.press('Escape');
  await pause(500);
  await click(nav('Settings'));
  await pause(800);
  const audit = page.getByText('Audit log').first();
  await moveTo(audit);
  await scroll(500);
  await pause(2500);
} else if (scene === 'report') {
  // The self-contained HTML report of a stored run (run ID passed in), as a judge would open it.
  await openExampleProject();
  const id = await page.evaluate(async () => (await fetch('/api/state').then((r) => r.json())).activeProjectId);
  await page.goto(`${DASH}/api/projects/${id}/runs/${process.argv[3]}/files/report.html`);
  await pause(2000);
  for (let i = 0; i < 6; i++) {
    await scroll(450);
    await pause(900);
  }
} else {
  console.error('scene must be one of: problem | verify | proof');
  process.exit(2);
}

await pause(800);
const video = page.video();
await context.close();
await browser.close();
const src = await video.path();
const dest = path.join(outDir, `${scene}.webm`);
fs.copyFileSync(src, dest);
fs.rmSync(tmpDir, { recursive: true, force: true });
console.log('recorded', path.relative(root, dest));
