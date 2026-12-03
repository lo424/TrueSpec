import { AxeBuilder } from '@axe-core/playwright';
import type { BrowserContext, Locator as PwLocator, Page } from 'playwright';
import { SECRET_MASK, type A11yViolation, type FailureInfo, type Step, type StepValue } from '@kiroproof/core';
import { describeLocator, looksSensitive, toLocator } from './locator.js';

/** A step failure with enough information to explain it to a human or an agent. */
export class StepFailure extends Error {
  constructor(
    message: string,
    readonly kind: FailureInfo['kind'],
    readonly expected?: string,
    readonly actual?: string,
    readonly transient = false,
  ) {
    super(message);
  }
}

export interface StepContext {
  page: Page;
  context: BrowserContext;
  baseURL: string;
  stepTimeout: number;
  navigationTimeout: number;
  signal?: AbortSignal;
  takeScreenshot: (name: string, description: string, fullPage?: boolean) => Promise<void>;
  recordA11y: (violations: A11yViolation[], failOn: string[]) => Promise<void>;
}

const q = (s: string) => `"${s.length > 80 ? s.slice(0, 77) + '…' : s}"`;

export function valueIsSecret(step: Step): boolean {
  return step.action === 'fill' && (typeof step.value !== 'string' || looksSensitive(step.target));
}

/** Human-readable one-liner for a step. Secret values are always masked. */
export function describeStep(step: Step): string {
  const t = 'target' in step && step.target ? describeLocator(step.target) : '';
  switch (step.action) {
    case 'navigate': return `navigate to ${step.path}`;
    case 'reload': return 'reload the page';
    case 'clearStorage': return 'clear cookies, localStorage and sessionStorage';
    case 'click': return `click ${t}`;
    case 'fill': return `fill ${t} with ${valueIsSecret(step) ? SECRET_MASK : q(step.value as string)}`;
    case 'select': return `select ${q(step.value)} in ${t}`;
    case 'check': return `check ${t}`;
    case 'uncheck': return `uncheck ${t}`;
    case 'hover': return `hover ${t}`;
    case 'press': return `press ${step.key}${t ? ` in ${t}` : ''}`;
    case 'waitForVisible': return `wait until ${t} is visible`;
    case 'waitForHidden': return `wait until ${t} is hidden`;
    case 'expectVisible': return `expect ${t} to be visible`;
    case 'expectHidden': return `expect ${t} to be hidden`;
    case 'expectText': return `expect ${t} to ${step.exact ? 'have text' : 'contain'} ${q(step.text)}`;
    case 'expectValue': return `expect ${t} to have value ${q(step.value)}`;
    case 'expectChecked': return `expect ${t} to be ${step.checked === false ? 'unchecked' : 'checked'}`;
    case 'expectCount': return `expect ${step.count} element(s) matching ${t}`;
    case 'expectURL': return `expect URL ${step.path ? `path to be ${q(step.path)}` : `to contain ${q(step.contains ?? '')}`}`;
    case 'expectTitle': return `expect page title ${step.exact ? 'to be' : 'to contain'} ${q(step.title)}`;
    case 'screenshot': return `capture screenshot${step.name ? ` "${step.name}"` : ''}`;
    case 'checkAccessibility': return `run axe-core accessibility scan (fail on ${(step.failOn ?? ['serious', 'critical']).join(', ')})`;
  }
}

function resolveValue(v: StepValue): string {
  if (typeof v === 'string') return v;
  const val = process.env[v.env];
  if (val === undefined) throw new StepFailure(`Environment variable ${v.env} is not set`, 'internal', `${v.env} to be set`, 'not set');
  return val;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Polls `probe` until it reports ok or the timeout elapses; returns the last observation. */
async function poll<T>(timeout: number, probe: () => Promise<{ ok: boolean; actual: T }>, signal?: AbortSignal): Promise<{ ok: boolean; actual: T }> {
  const end = Date.now() + timeout;
  let last = await probe();
  while (!last.ok && Date.now() < end) {
    if (signal?.aborted) break;
    await sleep(100);
    last = await probe();
  }
  return last;
}

async function visibleCount(loc: PwLocator): Promise<{ total: number; visible: number }> {
  const total = await loc.count();
  let visible = 0;
  for (let i = 0; i < Math.min(total, 25); i++) if (await loc.nth(i).isVisible().catch(() => false)) visible++;
  return { total, visible };
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

function checkNavigation(status: number | undefined, url: string) {
  if (status !== undefined && status >= 400) {
    throw new StepFailure(`Navigation to ${url} returned HTTP ${status}`, 'navigation', 'a 2xx/3xx response', `HTTP ${status}`);
  }
}

/** Executes one declarative step. Throws StepFailure on assertion/action failures. */
export async function executeStep(ctx: StepContext, step: Step): Promise<void> {
  const { page } = ctx;
  const timeout = step.timeout ?? ctx.stepTimeout;
  const loc = 'target' in step && step.target ? toLocator(page, step.target) : null;
  const t = 'target' in step && step.target ? describeLocator(step.target) : '';

  switch (step.action) {
    case 'navigate': {
      const url = new URL(step.path, ctx.baseURL).toString();
      const resp = await page.goto(url, { timeout: step.timeout ?? ctx.navigationTimeout, waitUntil: 'load' });
      checkNavigation(resp?.status(), url);
      return;
    }
    case 'reload': {
      const resp = await page.reload({ timeout: step.timeout ?? ctx.navigationTimeout, waitUntil: 'load' });
      checkNavigation(resp?.status(), page.url());
      return;
    }
    case 'clearStorage': {
      await ctx.context.clearCookies();
      if (/^https?:/.test(page.url())) {
        // Fixed, KiroProof-owned snippet — never user-supplied code.
        await page.evaluate(() => {
          localStorage.clear();
          sessionStorage.clear();
        });
      }
      return;
    }
    case 'click': return void (await loc!.click({ timeout }));
    case 'fill': return void (await loc!.fill(resolveValue(step.value), { timeout }));
    case 'select': return void (await loc!.selectOption(step.value, { timeout }));
    case 'check': return void (await loc!.check({ timeout }));
    case 'uncheck': return void (await loc!.uncheck({ timeout }));
    case 'hover': return void (await loc!.hover({ timeout }));
    case 'press':
      if (loc) await loc.press(step.key, { timeout });
      else await page.keyboard.press(step.key);
      return;
    case 'waitForVisible':
    case 'expectVisible': {
      const r = await poll(timeout, async () => {
        const c = await visibleCount(loc!);
        return { ok: c.visible > 0, actual: c };
      }, ctx.signal);
      if (!r.ok) {
        const actual = r.actual.total === 0 ? 'no matching element on the page' : `${r.actual.total} matching element(s), none visible`;
        throw new StepFailure(`Expected ${t} to be visible within ${timeout} ms`, 'assertion', `${t} visible`, actual);
      }
      return;
    }
    case 'waitForHidden':
    case 'expectHidden': {
      const r = await poll(timeout, async () => {
        const c = await visibleCount(loc!);
        return { ok: c.visible === 0, actual: c };
      }, ctx.signal);
      if (!r.ok) throw new StepFailure(`Expected ${t} to be hidden within ${timeout} ms`, 'assertion', `${t} hidden or absent`, `${r.actual.visible} visible element(s)`);
      return;
    }
    case 'expectText': {
      const want = norm(step.text);
      const r = await poll(timeout, async () => {
        const n = await loc!.count();
        if (n === 0) return { ok: false, actual: null as string | null };
        const texts: string[] = [];
        for (let i = 0; i < Math.min(n, 25); i++) texts.push(norm((await loc!.nth(i).innerText().catch(() => '')) ?? ''));
        const ok = texts.some((x) => (step.exact ? x === want : x.includes(want)));
        return { ok, actual: texts[0] ?? '' };
      }, ctx.signal);
      if (!r.ok) {
        throw new StepFailure(
          `Expected ${t} to ${step.exact ? 'have text' : 'contain'} "${want}"`,
          'assertion',
          step.exact ? `text "${want}"` : `text containing "${want}"`,
          r.actual === null ? 'no matching element on the page' : r.actual === '' ? 'empty or hidden element (no visible text)' : `"${r.actual.slice(0, 300)}"`,
        );
      }
      return;
    }
    case 'expectValue': {
      const r = await poll(timeout, async () => {
        if ((await loc!.count()) === 0) return { ok: false, actual: null as string | null };
        const v = await loc!.first().inputValue().catch(() => null);
        return { ok: v === step.value, actual: v };
      }, ctx.signal);
      if (!r.ok) throw new StepFailure(`Expected ${t} to have value "${step.value}"`, 'assertion', `"${step.value}"`, r.actual === null ? 'no matching input' : `"${r.actual}"`);
      return;
    }
    case 'expectChecked': {
      const want = step.checked !== false;
      const r = await poll(timeout, async () => {
        if ((await loc!.count()) === 0) return { ok: false, actual: null as boolean | null };
        const v = await loc!.first().isChecked().catch(() => null);
        return { ok: v === want, actual: v };
      }, ctx.signal);
      if (!r.ok) throw new StepFailure(`Expected ${t} to be ${want ? 'checked' : 'unchecked'}`, 'assertion', want ? 'checked' : 'unchecked', r.actual === null ? 'no matching element' : r.actual ? 'checked' : 'unchecked');
      return;
    }
    case 'expectCount': {
      const r = await poll(timeout, async () => {
        const n = await loc!.count();
        return { ok: n === step.count, actual: n };
      }, ctx.signal);
      if (!r.ok) throw new StepFailure(`Expected ${step.count} element(s) matching ${t}`, 'assertion', String(step.count), String(r.actual));
      return;
    }
    case 'expectURL': {
      const r = await poll(timeout, async () => {
        const u = new URL(page.url());
        const ok = step.path !== undefined ? u.pathname === step.path : u.href.includes(step.contains ?? '');
        return { ok, actual: step.path !== undefined ? u.pathname : u.href };
      }, ctx.signal);
      if (!r.ok) throw new StepFailure('URL did not match', 'assertion', step.path !== undefined ? `path ${step.path}` : `URL containing ${step.contains}`, r.actual);
      return;
    }
    case 'expectTitle': {
      const r = await poll(timeout, async () => {
        const title = await page.title();
        return { ok: step.exact ? title === step.title : title.includes(step.title), actual: title };
      }, ctx.signal);
      if (!r.ok) throw new StepFailure('Page title did not match', 'assertion', step.exact ? `"${step.title}"` : `title containing "${step.title}"`, `"${r.actual}"`);
      return;
    }
    case 'screenshot':
      await ctx.takeScreenshot(step.name ?? 'step', step.description ?? describeStep(step), step.fullPage);
      return;
    case 'checkAccessibility': {
      const failOn = step.failOn ?? ['serious', 'critical'];
      let builder = new AxeBuilder({ page });
      if (step.include) builder = builder.include(step.include);
      const result = await builder.analyze();
      const violations: A11yViolation[] = result.violations.map((v) => ({
        id: v.id,
        impact: v.impact ?? null,
        help: v.help,
        helpUrl: v.helpUrl,
        nodes: v.nodes.length,
        targets: v.nodes.slice(0, 10).map((n) => n.target.join(' ')),
      }));
      await ctx.recordA11y(violations, failOn);
      const blocking = violations.filter((v) => v.impact && (failOn as string[]).includes(v.impact));
      if (blocking.length) {
        throw new StepFailure(
          `${blocking.length} accessibility violation(s) at or above "${failOn.join('/')}" impact`,
          'assertion',
          `no ${failOn.join('/')} axe-core violations`,
          blocking.map((v) => `${v.id} (${v.impact}, ${v.nodes} node${v.nodes === 1 ? '' : 's'})`).join('; '),
        );
      }
      return;
    }
  }
}
