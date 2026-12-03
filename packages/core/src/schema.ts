import { z } from 'zod';

/** IDs are short, filesystem-safe and human readable: REQ-001, TEST_login, etc. */
export const idSchema = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/, 'IDs must start with a letter and contain only letters, digits, "-" or "_" (max 64)');

export const categorySchema = z.enum([
  'functional',
  'navigation',
  'persistence',
  'validation',
  'accessibility',
  'error-handling',
  'security',
]);
export type RequirementCategory = z.infer<typeof categorySchema>;

export const prioritySchema = z.enum(['critical', 'high', 'medium', 'low']);
export type Priority = z.infer<typeof prioritySchema>;

/** Structured locators are preferred over raw selectors because they survive markup changes. */
export const locatorSchema = z.union([
  z.string().min(1).max(500),
  z.strictObject({ role: z.string().min(1).max(40), name: z.string().max(200).optional(), exact: z.boolean().optional() }),
  z.strictObject({ label: z.string().min(1).max(200), exact: z.boolean().optional() }),
  z.strictObject({ testId: z.string().min(1).max(200) }),
  z.strictObject({ text: z.string().min(1).max(200), exact: z.boolean().optional() }),
  z.strictObject({ placeholder: z.string().min(1).max(200) }),
]);
export type Locator = z.infer<typeof locatorSchema>;

/** Fill values may come from KIROPROOF_* environment variables so credentials never live in config. */
export const valueSchema = z.union([
  z.string().max(10_000),
  z.strictObject({ env: z.string().regex(/^KIROPROOF_[A-Z0-9_]+$/, 'Only KIROPROOF_* environment variables may be referenced') }),
]);
export type StepValue = z.infer<typeof valueSchema>;

const base = {
  description: z.string().max(500).optional(),
  timeout: z.number().int().min(100).max(120_000).optional(),
};
const target = { target: locatorSchema };

export const stepSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('navigate'), path: z.string().min(1).max(2000), ...base }),
  z.strictObject({ action: z.literal('reload'), ...base }),
  z.strictObject({ action: z.literal('clearStorage'), ...base }),
  z.strictObject({ action: z.literal('click'), ...target, ...base }),
  z.strictObject({ action: z.literal('fill'), ...target, value: valueSchema, ...base }),
  z.strictObject({ action: z.literal('select'), ...target, value: z.string().max(500), ...base }),
  z.strictObject({ action: z.literal('check'), ...target, ...base }),
  z.strictObject({ action: z.literal('uncheck'), ...target, ...base }),
  z.strictObject({ action: z.literal('hover'), ...target, ...base }),
  z.strictObject({ action: z.literal('press'), target: locatorSchema.optional(), key: z.string().min(1).max(50), ...base }),
  z.strictObject({ action: z.literal('waitForVisible'), ...target, ...base }),
  z.strictObject({ action: z.literal('waitForHidden'), ...target, ...base }),
  z.strictObject({ action: z.literal('expectVisible'), ...target, ...base }),
  z.strictObject({ action: z.literal('expectHidden'), ...target, ...base }),
  z.strictObject({ action: z.literal('expectText'), ...target, text: z.string().max(2000), exact: z.boolean().optional(), ...base }),
  z.strictObject({ action: z.literal('expectValue'), ...target, value: z.string().max(2000), ...base }),
  z.strictObject({ action: z.literal('expectChecked'), ...target, checked: z.boolean().default(true), ...base }),
  z.strictObject({ action: z.literal('expectCount'), ...target, count: z.number().int().min(0).max(10_000), ...base }),
  z.strictObject({
    action: z.literal('expectURL'),
    path: z.string().max(2000).optional(),
    contains: z.string().max(2000).optional(),
    ...base,
  }),
  z.strictObject({ action: z.literal('expectTitle'), title: z.string().max(500), exact: z.boolean().optional(), ...base }),
  z.strictObject({ action: z.literal('screenshot'), name: z.string().regex(/^[A-Za-z0-9_-]{1,60}$/).optional(), fullPage: z.boolean().optional(), ...base }),
  z.strictObject({
    action: z.literal('checkAccessibility'),
    failOn: z.array(z.enum(['minor', 'moderate', 'serious', 'critical'])).optional(),
    include: z.string().max(500).optional(),
    ...base,
  }),
]);
export type Step = z.infer<typeof stepSchema>;
export type StepAction = Step['action'];
export const STEP_ACTIONS = stepSchema.options.map((o) => o.shape.action.value) as StepAction[];

export const testSchema = z.strictObject({
  id: idSchema,
  name: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  expected: z.string().max(2000).optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
  skip: z.union([z.boolean(), z.string().max(300)]).optional(),
  /** 1-based numbers of the requirement's acceptance criteria this test provides evidence for. */
  criteria: z.array(z.number().int().min(1).max(50)).max(50).optional(),
  destructive: z.boolean().optional(),
  steps: z.array(stepSchema).min(1).max(200),
});
export type TestDefinition = z.infer<typeof testSchema>;

export const requirementSchema = z.strictObject({
  id: idSchema,
  title: z.string().min(1).max(200),
  description: z.string().max(5000).default(''),
  category: categorySchema.default('functional'),
  priority: prioritySchema.default('medium'),
  acceptanceCriteria: z.array(z.string().max(1000)).max(50).optional(),
  source: z.string().max(500).optional(),
  tests: z.array(testSchema).max(200).default([]),
});
export type RequirementDefinition = z.infer<typeof requirementSchema>;

const httpUrl = z
  .string()
  .url()
  .refine((u) => /^https?:\/\//i.test(u), 'Only http(s) URLs are supported');

export const configSchema = z
  .strictObject({
    $schema: z.string().optional(),
    version: z.literal(1).default(1),
    name: z.string().min(1).max(120),
    baseURL: httpUrl,
    allowedOrigins: z.array(httpUrl).max(20).default([]),
    requirementSources: z.array(z.string().min(1).max(500)).max(50).default([]),
    browser: z
      .strictObject({
        name: z.literal('chromium').default('chromium'),
        headless: z.boolean().default(true),
        viewport: z.strictObject({ width: z.number().int().min(320).max(3840), height: z.number().int().min(320).max(2160) }).default({ width: 1280, height: 800 }),
      })
      .default({ name: 'chromium', headless: true, viewport: { width: 1280, height: 800 } }),
    timeouts: z
      .strictObject({
        step: z.number().int().min(500).max(120_000).default(5_000),
        test: z.number().int().min(1_000).max(600_000).default(60_000),
        navigation: z.number().int().min(1_000).max(120_000).default(15_000),
      })
      .default({ step: 5_000, test: 60_000, navigation: 15_000 }),
    evidence: z
      .strictObject({
        screenshots: z.enum(['on-failure', 'always', 'off']).default('on-failure'),
        trace: z.enum(['on-failure', 'always', 'off']).default('on-failure'),
        retainRuns: z.number().int().min(1).max(1000).default(50),
      })
      .default({ screenshots: 'on-failure', trace: 'on-failure', retainRuns: 50 }),
    retries: z.number().int().min(0).max(3).default(0),
    allowDestructive: z.boolean().default(false),
    requirements: z.array(requirementSchema).max(1000).default([]),
  })
  .superRefine((cfg, ctx) => {
    const reqIds = new Map<string, number>();
    const testIds = new Map<string, string>();
    cfg.requirements.forEach((r, ri) => {
      if (reqIds.has(r.id)) {
        ctx.addIssue({ code: 'custom', path: ['requirements', ri, 'id'], message: `Duplicate requirement ID "${r.id}"` });
      }
      reqIds.set(r.id, ri);
      r.tests.forEach((t, ti) => {
        const prev = testIds.get(t.id);
        if (prev) {
          ctx.addIssue({ code: 'custom', path: ['requirements', ri, 'tests', ti, 'id'], message: `Duplicate test ID "${t.id}" (also in ${prev})` });
        }
        testIds.set(t.id, r.id);
        t.steps.forEach((s, si) => {
          if (s.action === 'navigate') {
            const problem = checkNavigationTarget(s.path, cfg.baseURL, cfg.allowedOrigins);
            if (problem) ctx.addIssue({ code: 'custom', path: ['requirements', ri, 'tests', ti, 'steps', si, 'path'], message: problem });
          }
        });
      });
    });
  });

export type KiroProofConfigInput = z.input<typeof configSchema>;
export type KiroProofConfig = z.output<typeof configSchema>;

/** Returns an error message if `path` would leave the allowed origins, otherwise null. */
export function checkNavigationTarget(path: string, baseURL: string, allowedOrigins: string[] = []): string | null {
  let url: URL;
  try {
    url = new URL(path, baseURL);
  } catch {
    return `"${path}" is not a valid path or URL`;
  }
  if (!/^https?:$/.test(url.protocol)) return `Navigation to "${url.protocol}" URLs is not allowed`;
  const allowed = new Set([new URL(baseURL).origin, ...allowedOrigins.map((o) => new URL(o).origin)]);
  if (!allowed.has(url.origin)) {
    return `Navigation to ${url.origin} is outside baseURL; add it to "allowedOrigins" if this is intentional`;
  }
  return null;
}

export interface ConfigIssue {
  path: string;
  message: string;
}

/** Converts Zod issues into stable "requirements[0].tests[1].id: message" strings. */
export function formatIssues(error: z.ZodError): ConfigIssue[] {
  return error.issues.map((i) => ({
    path: i.path.reduce<string>((acc, p) => (typeof p === 'number' ? `${acc}[${p}]` : acc ? `${acc}.${String(p)}` : String(p)), '') || '(root)',
    message: i.message,
  }));
}
