import { z } from 'zod';
import { KiroProofError } from './errors.js';
import {
  categorySchema,
  formatIssues,
  prioritySchema,
  requirementSchema,
  type Priority,
  type RequirementCategory,
  type RequirementDefinition,
  type Step,
  type TestDefinition,
} from './schema.js';

export type SourceFormat = 'kiroproof-markdown' | 'kiro-spec' | 'json';

export interface ImportedRequirement {
  id: string;
  title: string;
  description: string;
  category: RequirementCategory;
  priority: Priority;
  acceptanceCriteria: string[];
  /** `relative/file.md:12` */
  source: string;
}

export interface Ambiguity {
  term: string;
  reason: string;
  suggestion: string;
}

export interface ImportResult {
  format: SourceFormat;
  requirements: ImportedRequirement[];
  warnings: string[];
}

/** Detects which supported format a requirements file uses. Unsupported files are rejected, not guessed. */
export function detectFormat(fileName: string, content: string): SourceFormat {
  if (/\.json$/i.test(fileName)) return 'json';
  if (/^#{2,3}\s+Requirement\s+\d+/im.test(content)) return 'kiro-spec';
  if (/^##\s+[A-Za-z][A-Za-z0-9_-]*-\d+\s*[:—–-]/m.test(content)) return 'kiroproof-markdown';
  throw new KiroProofError(
    'IMPORT_UNSUPPORTED',
    `${fileName} is not in a supported requirements format`,
    'Supported: KiroProof Markdown ("## REQ-001: Title"), Kiro spec requirements.md ("### Requirement 1: Title"), or JSON.',
  );
}

export function parseRequirementsSource(fileName: string, content: string): ImportResult {
  const format = detectFormat(fileName, content);
  if (format === 'json') return parseJsonRequirements(fileName, content);
  if (format === 'kiro-spec') return parseKiroSpec(fileName, content);
  return parseKiroProofMarkdown(fileName, content);
}

const META_RE = /^\s*(?:[-*]\s*)?(?:\*\*)?(category|priority)(?:\*\*)?\s*:\s*(?:\*\*)?\s*([A-Za-z-]+)/i;

/** `## REQ-001: Title` sections with optional `Category:` / `Priority:` lines and bullet acceptance criteria. */
export function parseKiroProofMarkdown(fileName: string, content: string): ImportResult {
  const lines = content.split(/\r?\n/);
  const out: ImportedRequirement[] = [];
  const warnings: string[] = [];
  let cur: (ImportedRequirement & { inCriteria: boolean; desc: string[] }) | null = null;
  const flush = () => {
    if (!cur) return;
    const { inCriteria: _i, desc, ...req } = cur;
    req.description = desc.join(' ').replace(/\s+/g, ' ').trim();
    out.push(req);
    cur = null;
  };
  lines.forEach((line, idx) => {
    const h = /^##\s+([A-Za-z][A-Za-z0-9_-]*-\d+)\s*[:—–-]\s*(.+?)\s*$/.exec(line);
    if (h) {
      flush();
      cur = {
        id: h[1]!,
        title: h[2]!,
        description: '',
        category: 'functional',
        priority: 'medium',
        acceptanceCriteria: [],
        source: `${fileName}:${idx + 1}`,
        inCriteria: false,
        desc: [],
      };
      return;
    }
    if (!cur) return;
    const c: ImportedRequirement & { inCriteria: boolean; desc: string[] } = cur;
    if (/^#{1,2}\s/.test(line)) {
      flush();
      return;
    }
    const meta = META_RE.exec(line);
    if (meta) {
      const key = meta[1]!.toLowerCase();
      const val = meta[2]!.toLowerCase();
      if (key === 'category') {
        const parsed = categorySchema.safeParse(val);
        if (parsed.success) c.category = parsed.data;
        else warnings.push(`${c.id}: unknown category "${val}" (line ${idx + 1}); using "functional"`);
      } else {
        const parsed = prioritySchema.safeParse(val);
        if (parsed.success) c.priority = parsed.data;
        else warnings.push(`${c.id}: unknown priority "${val}" (line ${idx + 1}); using "medium"`);
      }
      return;
    }
    if (/^#{3,}\s*acceptance criteria/i.test(line)) {
      c.inCriteria = true;
      return;
    }
    const bullet = /^\s*(?:[-*]|\d+\.)\s+(?:\[[ xX]\]\s+)?(.+)$/.exec(line);
    if (bullet && c.inCriteria) {
      c.acceptanceCriteria.push(bullet[1]!.trim());
      return;
    }
    if (line.trim()) c.desc.push(line.trim());
  });
  flush();
  return { format: 'kiroproof-markdown', requirements: dedupe(out, warnings), warnings };
}

/** Kiro spec `requirements.md`: `### Requirement N: Title`, `**User Story:**`, `#### Acceptance Criteria` numbered list. */
export function parseKiroSpec(fileName: string, content: string): ImportResult {
  const lines = content.split(/\r?\n/);
  const out: ImportedRequirement[] = [];
  const warnings: string[] = [];
  let cur: { req: ImportedRequirement; story: string[]; inCriteria: boolean } | null = null;
  const flush = () => {
    if (!cur) return;
    const text = [cur.req.title, cur.story.join(' '), ...cur.req.acceptanceCriteria].join(' ');
    cur.req.description = cur.story.join(' ').replace(/\*\*/g, '').replace(/^User Story:\s*/i, '').trim();
    cur.req.category = inferCategory(text);
    cur.req.priority = /\b(must|critical|security)\b/i.test(text) ? 'high' : 'medium';
    out.push(cur.req);
    cur = null;
  };
  lines.forEach((line, idx) => {
    const h = /^#{2,3}\s+Requirement\s+(\d+)\s*(?::\s*(.+?))?\s*$/i.exec(line);
    if (h) {
      flush();
      cur = {
        req: {
          id: `SPEC-${h[1]}`,
          title: h[2] ?? `Requirement ${h[1]}`,
          description: '',
          category: 'functional',
          priority: 'medium',
          acceptanceCriteria: [],
          source: `${fileName}:${idx + 1}`,
        },
        story: [],
        inCriteria: false,
      };
      return;
    }
    if (!cur) return;
    const c: { req: ImportedRequirement; story: string[]; inCriteria: boolean } = cur;
    if (/^#{1,3}\s/.test(line)) {
      flush();
      return;
    }
    if (/^#{4,}\s*acceptance criteria/i.test(line)) {
      c.inCriteria = true;
      return;
    }
    const item = /^\s*(?:\d+\.|[-*])\s+(.+)$/.exec(line);
    if (item && c.inCriteria) {
      c.req.acceptanceCriteria.push(item[1]!.trim());
      return;
    }
    if (!c.inCriteria && line.trim()) c.story.push(line.trim());
  });
  flush();
  if (out.length === 0) warnings.push('No "### Requirement N" sections were found.');
  return { format: 'kiro-spec', requirements: dedupe(out, warnings), warnings };
}

const jsonFileSchema = z.union([
  z.array(requirementSchema),
  z.object({ requirements: z.array(requirementSchema) }),
]);

export function parseJsonRequirements(fileName: string, content: string): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch (e) {
    throw new KiroProofError('CONFIG_INVALID', `${fileName} is not valid JSON: ${(e as Error).message}`);
  }
  const parsed = jsonFileSchema.safeParse(data);
  if (!parsed.success) {
    throw new KiroProofError('CONFIG_INVALID', `${fileName} does not match the requirements schema`, 'Each item needs at least "id" and "title".', formatIssues(parsed.error));
  }
  const list = Array.isArray(parsed.data) ? parsed.data : parsed.data.requirements;
  const warnings: string[] = [];
  const reqs = list.map((r: RequirementDefinition) => ({
    id: r.id,
    title: r.title,
    description: r.description,
    category: r.category,
    priority: r.priority,
    acceptanceCriteria: r.acceptanceCriteria ?? [],
    source: fileName,
  }));
  if (list.some((r) => r.tests.length > 0)) {
    warnings.push('Tests inside imported JSON requirement files are ignored; define tests in kiroproof.config.json.');
  }
  return { format: 'json', requirements: dedupe(reqs, warnings), warnings };
}

function dedupe(reqs: ImportedRequirement[], warnings: string[]): ImportedRequirement[] {
  const seen = new Set<string>();
  return reqs.filter((r) => {
    if (seen.has(r.id)) {
      warnings.push(`Duplicate requirement ID ${r.id} at ${r.source} was ignored`);
      return false;
    }
    seen.add(r.id);
    return true;
  });
}

const CATEGORY_KEYWORDS: [RequirementCategory, RegExp][] = [
  ['accessibility', /\b(accessib\w*|screen reader|keyboard|aria|contrast|a11y)\b/i],
  ['security', /\b(auth\w*|password|permission|xss|csrf|secure|security|encrypt\w*)\b/i],
  ['persistence', /\b(persist\w*|refresh\w*|reload\w*|saved?|stor(e|ed|age)|survive\w*)\b/i],
  ['validation', /\b(invalid|reject\w*|validat\w*|empty|required|must not be blank|error message)\b/i],
  ['navigation', /\b(navigat\w*|redirect\w*|link|route|page loads?)\b/i],
  ['error-handling', /\b(fail(s|ure)?|unavailable|offline|timeout|crash\w*|exception)\b/i],
];

export function inferCategory(text: string): RequirementCategory {
  for (const [cat, re] of CATEGORY_KEYWORDS) if (re.test(text)) return cat;
  return 'functional';
}

const VAGUE: { re: RegExp; reason: string; suggestion: string }[] = [
  { re: /\b(fast|quick(ly)?|responsive|performant|snappy|instant(ly)?|speedy)\b/i, reason: 'Performance words need a measurable target.', suggestion: 'State a threshold, e.g. "the list renders within 500 ms after load".' },
  { re: /\b(user[- ]friendly|intuitive|easy to use|simple|clean|nice|beautiful|modern|polished)\b/i, reason: 'Subjective quality cannot be checked automatically.', suggestion: 'Describe an observable behavior, e.g. "the Save button is labelled and reachable by keyboard".' },
  { re: /\b(secure|safe)\b/i, reason: '"Secure" needs a concrete threat or rule.', suggestion: 'Name the check, e.g. "unauthenticated users are redirected to /login".' },
  { re: /\b(appropriate(ly)?|properly|correctly|as expected|reasonable|adequate)\b/i, reason: 'The expected outcome is not specified.', suggestion: 'Write the exact expected result (text, URL, value).' },
  { re: /\b(etc\.?|and so on|various|some|several|many)\b/i, reason: 'Open-ended lists cannot be fully verified.', suggestion: 'List every case that must be tested.' },
  { re: /\b(scalable|robust|reliable|maintainable)\b/i, reason: 'Non-functional quality needs a measurable criterion.', suggestion: 'Specify a measurable target or move it out of browser verification.' },
];

/** Flags unmeasurable language. A sentence with a concrete number is considered measurable. */
export function findAmbiguities(text: string): Ambiguity[] {
  const found: Ambiguity[] = [];
  const hasNumber = /\d/.test(text);
  for (const v of VAGUE) {
    const m = v.re.exec(text);
    if (!m) continue;
    if (hasNumber && v.reason.startsWith('Performance')) continue;
    found.push({ term: m[0], reason: v.reason, suggestion: v.suggestion });
  }
  return found;
}

export interface SuggestedTest extends TestDefinition {
  suggested: true;
  rationale: string;
}

const TODO = (what: string) => ({ label: `TODO: ${what}` });

/**
 * Rule-based (no AI) scenario skeletons. Placeholders are marked TODO and accepted suggestions are
 * inserted as skipped tests, so an unreviewed suggestion can never be reported as passing.
 */
export function suggestTests(req: { id: string; title: string; description?: string; category: RequirementCategory; acceptanceCriteria?: string[] }, existingTestIds: Iterable<string> = []): SuggestedTest[] {
  const taken = new Set(existingTestIds);
  let n = 1;
  const nextId = () => {
    let id: string;
    do id = `${req.id}-T${n++}`;
    while (taken.has(id));
    taken.add(id);
    return id;
  };
  const quoted = [...`${req.title} ${req.description ?? ''} ${(req.acceptanceCriteria ?? []).join(' ')}`.matchAll(/"([^"]{1,60})"/g)].map((m) => m[1]!);
  const sample = quoted[0] ?? 'KiroProof sample';
  const mk = (name: string, rationale: string, steps: Step[]): SuggestedTest => ({ id: nextId(), name, rationale, suggested: true, steps });
  switch (req.category) {
    case 'persistence':
      return [
        mk(`${req.title} survives a page reload`, 'Persistence claims are only meaningful across a reload.', [
          { action: 'navigate', path: '/' },
          { action: 'fill', target: TODO('input for the item'), value: sample },
          { action: 'click', target: { role: 'button', name: 'TODO: save button name' } },
          { action: 'expectVisible', target: { text: sample } },
          { action: 'reload' },
          { action: 'expectVisible', target: { text: sample }, description: 'Item is still present after reload' },
        ]),
      ];
    case 'validation':
      return [
        mk(`${req.title}: empty input is rejected`, 'Validation needs a negative case that must be refused.', [
          { action: 'navigate', path: '/' },
          { action: 'fill', target: TODO('required field'), value: '' },
          { action: 'click', target: { role: 'button', name: 'TODO: submit button name' } },
          { action: 'expectVisible', target: { role: 'alert' }, description: 'An error message is shown' },
        ]),
      ];
    case 'navigation':
      return [
        mk(`${req.title}: navigation reaches the target page`, 'Navigation is verified by the resulting URL and a landmark on the page.', [
          { action: 'navigate', path: '/' },
          { action: 'click', target: { role: 'link', name: 'TODO: link name' } },
          { action: 'expectURL', contains: 'TODO-path' },
        ]),
      ];
    case 'accessibility':
      return [
        mk(`${req.title}: automated accessibility scan`, 'axe-core finds common issues; it is not a full audit.', [
          { action: 'navigate', path: '/' },
          { action: 'checkAccessibility', failOn: ['serious', 'critical'] },
        ]),
      ];
    case 'error-handling':
      return [
        mk(`${req.title}: error state is communicated`, 'Errors must be visible to the user, not just logged.', [
          { action: 'navigate', path: '/' },
          { action: 'click', target: { role: 'button', name: 'TODO: action that fails' } },
          { action: 'expectVisible', target: { role: 'alert' } },
        ]),
      ];
    default:
      return [
        mk(`${req.title}: happy path`, 'Exercise the main behavior and assert its visible result.', [
          { action: 'navigate', path: '/' },
          { action: 'click', target: { role: 'button', name: 'TODO: primary action' } },
          { action: 'expectVisible', target: { text: 'TODO: expected result' } },
        ]),
      ];
  }
}
