import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

/**
 * Prints a run's self-contained report.html to PDF with headless Chromium. The HTML has no scripts and embeds its
 * screenshots, so the PDF shows exactly what the HTML report shows. Network access is blocked while printing.
 */
export async function renderReportPdf(htmlFile: string, pdfFile: string): Promise<string> {
  if (!fs.existsSync(htmlFile)) throw new Error(`Report not found: ${htmlFile}`);
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ javaScriptEnabled: false });
    await context.route('**/*', (route) => (route.request().url().startsWith('file:') ? route.continue() : route.abort()));
    const page = await context.newPage();
    await page.goto(pathToFileURL(path.resolve(htmlFile)).href, { waitUntil: 'load' });
    await page.emulateMedia({ media: 'print' });
    fs.mkdirSync(path.dirname(path.resolve(pdfFile)), { recursive: true });
    await page.pdf({ path: pdfFile, format: 'A4', printBackground: true, margin: { top: '14mm', bottom: '14mm', left: '12mm', right: '12mm' } });
    return pdfFile;
  } finally {
    await browser.close();
  }
}
