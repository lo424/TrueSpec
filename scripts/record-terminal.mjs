/* global document -- runs inside the page */
// Records a terminal-style replay of REAL saved CLI output (for the demo video).
// Usage: node scripts/record-terminal.mjs <output.txt> <name> "<command shown>" [msPerLine]
// The caption states it is a sped-up replay of a real run; the output text is not edited.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const [file, name, command, perLine = '120'] = process.argv.slice(2);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'recordings');
const tmp = path.join(outDir, `.tmp-${name}`);
fs.mkdirSync(tmp, { recursive: true });
// Hide local paths, exactly like the dashboard recordings.
const scrub = (t) => [root, root.replace(/\\/g, '/'), os.homedir(), os.homedir().replace(/\\/g, '/')].reduce((acc, p, i) => acc.split(p).join(i < 2 ? '~/truespec' : '~'), t);
const lines = scrub(fs.readFileSync(file, 'utf8')).replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'), '').split(/\r?\n/);

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;background:#07090A;font:15px/1.5 "Cascadia Code",Consolas,monospace;font-variant-ligatures:none;font-feature-settings:"calt" 0,"liga" 0;color:#d7e6dc}
.win{margin:28px;border:1px solid #1F2C24;border-radius:12px;overflow:hidden;height:calc(100vh - 56px);display:flex;flex-direction:column;box-shadow:0 0 30px -10px #B7F34B55}
.bar{background:#0F1512;padding:9px 14px;color:#9DB0A4;font-size:13px;display:flex;gap:8px;align-items:center}
.dot{width:11px;height:11px;border-radius:50%;background:#1F2C24}
.body{padding:16px 18px;overflow:hidden;flex:1;white-space:pre-wrap}
.cmd{color:#B7F34B}.ok{color:#3DDC97}.bad{color:#FF5C7A}.warn{color:#FFB347}.dim{color:#6f8476}
.note{position:fixed;right:44px;bottom:40px;color:#6f8476;font:12px system-ui}
</style></head><body><div class="win"><div class="bar"><span class="dot"></span><span class="dot"></span><span class="dot"></span>&nbsp; terminal — truespec</div><div class="body" id="b"></div></div>
<div class="note">Replay of real output — sped up, progress lines trimmed</div></body></html>`;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: tmp, size: { width: 1280, height: 720 } } });
const page = await ctx.newPage();
await page.setContent(html);
await page.waitForTimeout(600);
await page.evaluate(async ({ command, lines, perLine }) => {
  const b = document.getElementById('b');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const add = (text, cls) => {
    const d = document.createElement('div');
    if (cls) d.className = cls;
    d.textContent = text;
    b.appendChild(d);
    while (b.scrollHeight > b.clientHeight && b.firstChild) b.removeChild(b.firstChild);
    return d;
  };
  const c = add('$ ', 'cmd');
  for (const ch of command) {
    c.textContent += ch;
    await sleep(28);
  }
  await sleep(500);
  for (const l of lines) {
    const cls = /killed|PASSED|✓/.test(l) ? 'ok' : /survived|FAILED|✕/.test(l) ? 'warn' : /Mutation score|passed .*failed|Overall/.test(l) ? 'cmd' : /^\s*$/.test(l) ? '' : 'dim';
    add(l, cls);
    await sleep(perLine);
  }
  await sleep(2500);
}, { command, lines, perLine: Number(perLine) });
const video = page.video();
await ctx.close();
await browser.close();
fs.copyFileSync(await video.path(), path.join(outDir, `${name}.webm`));
fs.rmSync(tmp, { recursive: true, force: true });
console.log('recorded', `recordings/${name}.webm`);
