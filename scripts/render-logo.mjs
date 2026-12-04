/* global window -- runs inside the page */
import { chromium } from 'playwright';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const dir = path.resolve('build3/logo'), secs = Number(process.argv[2] || 6.5), fps = 30;
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await p.goto(pathToFileURL(path.resolve('logo-anim.html')).href);
for (let i = 0; i < secs * fps; i++) {
  await p.evaluate((t) => window.draw(t), i / fps);
  await p.screenshot({ path: path.join(dir, `f${String(i).padStart(4, '0')}.png`) });
}
await b.close(); console.log('frames', secs * fps);
