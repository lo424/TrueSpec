import type { Page } from 'playwright';
import type { Locator } from '@kiroproof/core';

export interface LocatorSuggestion {
  locator: Locator;
  /** What was found on the page, e.g. `button "Save assignment"`. */
  found: string;
  /** 0–1 similarity between the wanted and found names. */
  score: number;
}

/** The human-meaningful string a locator searches for (null for raw CSS selectors). */
export function wantedName(l: Locator): string | null {
  if (typeof l === 'string') return null;
  if ('name' in l && l.name) return l.name;
  if ('label' in l) return l.label;
  if ('text' in l) return l.text;
  if ('testId' in l) return l.testId;
  if ('placeholder' in l) return l.placeholder;
  return null;
}

/** Similarity from token overlap plus normalised edit distance; deterministic, no AI involved. */
export function similarity(a: string, b: string): number {
  const x = a.toLowerCase().trim();
  const y = b.toLowerCase().trim();
  if (!x || !y) return 0;
  if (x === y) return 1;
  const tok = (s: string) => new Set(s.split(/[^a-z0-9]+/).filter(Boolean));
  const ta = tok(x);
  const tb = tok(y);
  const shared = [...ta].filter((t) => tb.has(t)).length;
  const jaccard = shared / Math.max(1, new Set([...ta, ...tb]).size);
  const n = x.length;
  const m = y.length;
  const d: number[] = Array.from({ length: m + 1 }, (_, j) => j);
  for (let i = 1; i <= n; i++) {
    let prev = d[0]!;
    d[0] = i;
    for (let j = 1; j <= m; j++) {
      const tmp = d[j]!;
      d[j] = Math.min(d[j]! + 1, d[j - 1]! + 1, prev + (x[i - 1] === y[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  const edit = 1 - d[m]! / Math.max(n, m);
  const contains = x.includes(y) || y.includes(x) ? 0.15 : 0;
  return Math.min(1, Math.max(jaccard, edit) + contains);
}

/** Fixed snippet (never user code): lists visible, named candidates on the page. */
const CANDIDATES = `(() => {
  const out = [];
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const name = (el) => (el.getAttribute('aria-label') || (el.labels && el.labels[0] && el.labels[0].innerText) || el.innerText || el.value || el.getAttribute('placeholder') || '').trim().replace(/\\s+/g, ' ').slice(0, 120);
  const roleOf = (el) => el.getAttribute('role') || ({ BUTTON: 'button', A: 'link', SELECT: 'combobox', TEXTAREA: 'textbox', H1: 'heading', H2: 'heading', H3: 'heading' })[el.tagName] || (el.tagName === 'INPUT' ? ({ checkbox: 'checkbox', radio: 'radio', submit: 'button', button: 'button' })[el.type] || 'textbox' : null);
  for (const el of document.querySelectorAll('button, a[href], input, select, textarea, [role], h1, h2, h3, [data-testid], label')) {
    if (out.length >= 300 || !vis(el)) continue;
    out.push({ role: roleOf(el), name: name(el), label: el.labels && el.labels[0] ? el.labels[0].innerText.trim() : null, testId: el.getAttribute('data-testid'), tag: el.tagName.toLowerCase() });
  }
  return out;
})()`;

interface Candidate { role: string | null; name: string; label: string | null; testId: string | null; tag: string }

/**
 * Suggests up to three replacement locators for one that matched nothing. Suggestions are recorded with the
 * failure for a person (or agent) to review; KiroProof never rewrites a test by itself.
 */
export async function suggestLocators(page: Page, wanted: Locator): Promise<LocatorSuggestion[]> {
  const target = wantedName(wanted);
  if (!target || page.isClosed()) return [];
  const raw = (await page.evaluate(CANDIDATES).catch(() => [])) as Candidate[];
  const kind = typeof wanted === 'string' ? 'css' : 'role' in wanted ? 'role' : 'label' in wanted ? 'label' : 'testId' in wanted ? 'testId' : 'text';
  const scored: LocatorSuggestion[] = [];
  for (const c of raw) {
    let loc: Locator | null = null;
    let found = '';
    let score = 0;
    if (kind === 'testId' && c.testId) {
      score = similarity(target, c.testId);
      loc = { testId: c.testId };
      found = `[data-testid="${c.testId}"]`;
    } else if (kind === 'label' && c.label) {
      score = similarity(target, c.label);
      loc = { label: c.label, exact: true };
      found = `field labelled "${c.label}"`;
    } else if (c.name) {
      score = similarity(target, c.name);
      if (kind === 'role' && c.role) {
        if (typeof wanted !== 'string' && 'role' in wanted && wanted.role !== c.role) score *= 0.8;
        loc = { role: c.role, name: c.name };
        found = `${c.role} "${c.name}"`;
      } else {
        loc = { text: c.name };
        found = `${c.tag} "${c.name}"`;
      }
    }
    if (loc && score >= 0.45 && score < 1) scored.push({ locator: loc, found, score: Math.round(score * 100) / 100 });
  }
  const seen = new Set<string>();
  return scored
    .sort((a, b) => b.score - a.score)
    .filter((s) => (seen.has(s.found) ? false : (seen.add(s.found), true)))
    .slice(0, 3);
}

/**
 * Opens the app once and lists its visible, named controls (role + name, labels, test IDs). Used to ground
 * AI-drafted tests in elements that actually exist. Fixed snippet; no user code runs in the page.
 */
export async function collectPageInventory(baseURL: string, pathName = '/'): Promise<{ role: string | null; name: string; label: string | null; testId: string | null }[]> {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(new URL(pathName, baseURL).toString(), { waitUntil: 'load', timeout: 15_000 });
    const raw = (await page.evaluate(CANDIDATES)) as Candidate[];
    return raw.filter((c) => c.name || c.label || c.testId).slice(0, 120).map(({ role, name, label, testId }) => ({ role, name, label, testId }));
  } finally {
    await browser.close();
  }
}
