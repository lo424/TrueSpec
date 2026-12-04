/* global document, NodeFilter -- used inside page.evaluate(), which runs in the browser */
// Captures README screenshots from a running dashboard (default http://localhost:4317).
// Usage: node scripts/screenshots.mjs [baseUrl] [name.png …]   — open a project with at least one failing run first.
//   Pass file names to recapture only those.
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:4317';
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'images');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const only = process.argv.slice(3);
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Published screenshots must not reveal the machine's user name or folder layout:
// replace absolute paths shown on the page with neutral placeholders (text only, layout unchanged).
const variants = (p) => [p.replace(/\\/g, '\\\\'), p, p.replace(/\\/g, '/')];
const replacements = [...variants(repo).map((v) => [v, '~/kiroproof']), ...variants(os.homedir()).map((v) => [v, '~'])];
const redactLocalPaths = () =>
  page.evaluate((pairs) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      let t = n.nodeValue;
      for (const [from, to] of pairs) t = t.split(from).join(to);
      if (t !== n.nodeValue) n.nodeValue = t;
    }
    for (const el of document.querySelectorAll('[title]')) {
      let t = el.getAttribute('title');
      for (const [from, to] of pairs) t = t.split(from).join(to);
      el.setAttribute('title', t);
    }
  }, replacements);
const shot = async (url, name, wait) => {
  if (only.length && !only.includes(name)) return;
  await page.goto(base + url);
  if (wait) await page.getByText(wait).first().waitFor();
  await page.waitForTimeout(400);
  await redactLocalPaths();
  await page.screenshot({ path: path.join(out, name) });
  console.log('captured', name);
};
await shot('/', 'overview.png', 'Is the spec proven');
await shot('/verification', 'verification.png', 'Execution sequence');
await shot('/requirements', 'requirements.png', 'REQ-001');
await shot('/requirements?req=REQ-006', 'criteria.png', 'Acceptance criteria');
await shot('/history', 'history.png', 'Repair loop');
await shot('/integrations', 'integrations.png', 'Available MCP tools');
await browser.close();
