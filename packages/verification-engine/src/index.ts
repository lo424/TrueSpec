export { runVerification, type RunEvent, type RunOptions } from './runner.js';
export { describeStep, StepFailure } from './steps.js';
export { describeLocator, toLocator } from './locator.js';

import { chromium } from 'playwright';
import fs from 'node:fs';

/** Reports whether the Playwright Chromium binary is installed (used by `kiroproof doctor`). */
export function chromiumStatus(): { installed: boolean; path: string } {
  const p = chromium.executablePath();
  return { installed: fs.existsSync(p), path: p };
}
export { renderReportPdf } from './pdf.js';
export { notificationPayload, webhookAllowed } from './notify.js';
export { similarity, suggestLocators } from './heal.js';
export { collectPageInventory } from './heal.js';
export { generateMutants, runMutationTesting, type MutationReport } from './mutation.js';
