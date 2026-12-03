import fs from 'node:fs';
import path from 'node:path';
import { KiroProofError } from './errors.js';
import { sha256, writeFileAtomic } from './fsutil.js';
import { resolveInside } from './paths.js';
import { findAmbiguities, parseRequirementsSource, type Ambiguity } from './requirements.js';
import {
  configSchema,
  formatIssues,
  requirementSchema,
  type ConfigIssue,
  type KiroProofConfig,
  type Priority,
  type RequirementCategory,
  type RequirementDefinition,
  type TestDefinition,
} from './schema.js';

export const CONFIG_FILE = 'kiroproof.config.json';
export const DATA_DIR = '.kiroproof';

export interface ProjectRequirement {
  id: string;
  title: string;
  description: string;
  category: RequirementCategory;
  priority: Priority;
  acceptanceCriteria: string[];
  source: string;
  origin: 'config' | 'imported' | 'config+imported';
  tests: TestDefinition[];
  ambiguities: Ambiguity[];
}

export interface LoadedProject {
  dir: string;
  configPath: string;
  name: string;
  valid: boolean;
  issues: ConfigIssue[];
  config: KiroProofConfig | null;
  configHash: string;
  requirements: ProjectRequirement[];
  importWarnings: string[];
}

export function hasConfig(dir: string): boolean {
  return fs.existsSync(path.join(dir, CONFIG_FILE));
}

/** Loads and validates a project; never throws for an invalid config (issues are returned instead). */
export function loadProject(dir: string): LoadedProject {
  const abs = path.resolve(dir);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
    throw new KiroProofError('PROJECT_NOT_FOUND', `Project directory not found: ${abs}`, 'Check the path or select a different folder.');
  }
  const configPath = path.join(abs, CONFIG_FILE);
  if (!fs.existsSync(configPath)) {
    throw new KiroProofError('CONFIG_NOT_FOUND', `No ${CONFIG_FILE} in ${abs}`, 'Run "kiroproof init" or use "Create starter config" in the dashboard.');
  }
  const raw = fs.readFileSync(configPath, 'utf8');
  const configHash = sha256(raw).slice(0, 16);
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (e) {
    return invalid(abs, configPath, configHash, [{ path: '(root)', message: `Invalid JSON: ${(e as Error).message}` }]);
  }
  const parsed = configSchema.safeParse(json);
  if (!parsed.success) {
    const name = typeof (json as { name?: unknown })?.name === 'string' ? (json as { name: string }).name : path.basename(abs);
    return { ...invalid(abs, configPath, configHash, formatIssues(parsed.error)), name };
  }
  const config = parsed.data;
  const { requirements, warnings } = mergeRequirements(abs, config);
  return { dir: abs, configPath, name: config.name, valid: true, issues: [], config, configHash, requirements, importWarnings: warnings };
}

function invalid(dir: string, configPath: string, configHash: string, issues: ConfigIssue[]): LoadedProject {
  return { dir, configPath, name: path.basename(dir), valid: false, issues, config: null, configHash, requirements: [], importWarnings: [] };
}

/** Loads a project and throws if the configuration is invalid (used before running). */
export function loadValidProject(dir: string): LoadedProject & { config: KiroProofConfig } {
  const p = loadProject(dir);
  if (!p.valid || !p.config) {
    throw new KiroProofError(
      'CONFIG_INVALID',
      `${CONFIG_FILE} is invalid (${p.issues.length} issue${p.issues.length === 1 ? '' : 's'})`,
      p.issues.slice(0, 5).map((i) => `${i.path}: ${i.message}`).join('\n'),
      p.issues,
    );
  }
  return p as LoadedProject & { config: KiroProofConfig };
}

function mergeRequirements(dir: string, config: KiroProofConfig): { requirements: ProjectRequirement[]; warnings: string[] } {
  const warnings: string[] = [];
  const byId = new Map<string, ProjectRequirement>();
  for (const r of config.requirements) {
    byId.set(r.id, {
      id: r.id,
      title: r.title,
      description: r.description,
      category: r.category,
      priority: r.priority,
      acceptanceCriteria: r.acceptanceCriteria ?? [],
      source: r.source ?? CONFIG_FILE,
      origin: 'config',
      tests: r.tests,
      ambiguities: [],
    });
  }
  for (const src of config.requirementSources) {
    let file: string;
    try {
      file = resolveInside(dir, src);
    } catch (e) {
      warnings.push(`${src}: ${(e as Error).message}`);
      continue;
    }
    if (!fs.existsSync(file)) {
      warnings.push(`${src}: file not found`);
      continue;
    }
    try {
      const result = parseRequirementsSource(src.replace(/\\/g, '/'), fs.readFileSync(file, 'utf8'));
      warnings.push(...result.warnings.map((w) => `${src}: ${w}`));
      for (const imp of result.requirements) {
        const existing = byId.get(imp.id);
        if (existing) {
          existing.origin = 'config+imported';
          if (!existing.description) existing.description = imp.description;
          if (existing.acceptanceCriteria.length === 0) existing.acceptanceCriteria = imp.acceptanceCriteria;
          if (existing.source === CONFIG_FILE) existing.source = imp.source;
        } else {
          byId.set(imp.id, { ...imp, origin: 'imported', tests: [], ambiguities: [] });
        }
      }
    } catch (e) {
      warnings.push(`${src}: ${(e as Error).message}`);
    }
  }
  const requirements = [...byId.values()];
  for (const r of requirements) {
    r.ambiguities = findAmbiguities([r.title, r.description, ...r.acceptanceCriteria].join(' '));
    for (const t of r.tests) {
      const bad = (t.criteria ?? []).filter((n) => n > r.acceptanceCriteria.length);
      if (bad.length) warnings.push(`${t.id}: criteria ${bad.join(', ')} not found — ${r.id} has ${r.acceptanceCriteria.length} acceptance criteria`);
    }
  }
  return { requirements, warnings };
}

// ---------------------------------------------------------------------------
// Config editing — every write is validated first and written atomically.

function readRawConfig(dir: string): Record<string, unknown> {
  const file = path.join(dir, CONFIG_FILE);
  if (!fs.existsSync(file)) throw new KiroProofError('CONFIG_NOT_FOUND', `No ${CONFIG_FILE} in ${dir}`);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
  } catch (e) {
    throw new KiroProofError('CONFIG_INVALID', `Cannot edit ${CONFIG_FILE}: ${(e as Error).message}`, 'Fix the JSON syntax first.');
  }
}

/** Applies `mutate` to the raw config JSON, validates the result and writes it atomically. */
export function updateConfig(dir: string, mutate: (raw: Record<string, unknown>) => void): KiroProofConfig {
  const raw = readRawConfig(dir);
  mutate(raw);
  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) {
    throw new KiroProofError('CONFIG_INVALID', 'The change would make the configuration invalid', formatIssues(parsed.error).map((i) => `${i.path}: ${i.message}`).join('\n'), formatIssues(parsed.error));
  }
  writeFileAtomic(path.join(dir, CONFIG_FILE), JSON.stringify(raw, null, 2) + '\n');
  return parsed.data;
}

type RawReq = Record<string, unknown> & { id: string; tests?: unknown[] };

/** Adds or updates requirement metadata. Existing tests are preserved. */
export function upsertRequirement(dir: string, input: Omit<RequirementDefinition, 'tests'> & { tests?: TestDefinition[] }): void {
  const checked = requirementSchema.safeParse({ ...input, tests: input.tests ?? [] });
  if (!checked.success) {
    throw new KiroProofError('INVALID_INPUT', 'Invalid requirement', formatIssues(checked.error).map((i) => `${i.path}: ${i.message}`).join('\n'));
  }
  updateConfig(dir, (raw) => {
    const list = (Array.isArray(raw.requirements) ? raw.requirements : []) as RawReq[];
    const idx = list.findIndex((r) => r.id === input.id);
    const { tests, ...meta } = input;
    if (idx >= 0) list[idx] = { ...list[idx], ...meta, tests: tests ?? list[idx]!.tests ?? [] } as RawReq;
    else list.push({ ...meta, tests: tests ?? [] } as RawReq);
    raw.requirements = list;
  });
}

export function deleteRequirement(dir: string, id: string): void {
  updateConfig(dir, (raw) => {
    const list = (Array.isArray(raw.requirements) ? raw.requirements : []) as RawReq[];
    const next = list.filter((r) => r.id !== id);
    if (next.length === list.length) throw new KiroProofError('REQUIREMENT_NOT_FOUND', `Requirement ${id} is not defined in ${CONFIG_FILE}`);
    raw.requirements = next;
  });
}

/** Appends tests to a requirement; an imported-only requirement is materialized into the config. */
export function addTestsToRequirement(dir: string, reqId: string, tests: TestDefinition[], fallback?: Omit<RequirementDefinition, 'tests'>): void {
  updateConfig(dir, (raw) => {
    const list = (Array.isArray(raw.requirements) ? raw.requirements : []) as RawReq[];
    let req = list.find((r) => r.id === reqId);
    if (!req) {
      if (!fallback) throw new KiroProofError('REQUIREMENT_NOT_FOUND', `Requirement ${reqId} not found`);
      req = { ...fallback, tests: [] } as RawReq;
      list.push(req);
    }
    req.tests = [...(Array.isArray(req.tests) ? req.tests : []), ...tests];
    raw.requirements = list;
  });
}

export function addRequirementSource(dir: string, relPath: string): void {
  resolveInside(dir, relPath);
  updateConfig(dir, (raw) => {
    const list = (Array.isArray(raw.requirementSources) ? raw.requirementSources : []) as string[];
    if (!list.includes(relPath)) list.push(relPath);
    raw.requirementSources = list;
  });
}

// ---------------------------------------------------------------------------
// init

export interface InitPlan {
  files: { path: string; description: string; exists: boolean }[];
  config: Record<string, unknown>;
}

export function starterConfig(name: string, baseURL: string): Record<string, unknown> {
  return {
    version: 1,
    name,
    baseURL,
    requirementSources: [],
    evidence: { screenshots: 'on-failure', trace: 'on-failure', retainRuns: 50 },
    requirements: [
      {
        id: 'REQ-001',
        title: 'Home page loads',
        description: 'The application responds at the base URL and renders a page with a title.',
        category: 'navigation',
        priority: 'high',
        tests: [
          {
            id: 'TEST-001',
            name: 'Home page renders',
            expected: 'The page loads and the <body> is visible.',
            steps: [
              { action: 'navigate', path: '/' },
              { action: 'expectVisible', target: 'body' },
              { action: 'screenshot', name: 'home' },
            ],
          },
        ],
      },
    ],
  };
}

/** Describes what `init` would create without writing anything. */
export function planInit(dir: string, opts: { name?: string; baseURL?: string } = {}): InitPlan {
  const abs = path.resolve(dir);
  const name = opts.name ?? path.basename(abs);
  const baseURL = opts.baseURL ?? 'http://localhost:3000';
  return {
    files: [
      { path: CONFIG_FILE, description: 'Verification config with one starter requirement and test', exists: fs.existsSync(path.join(abs, CONFIG_FILE)) },
      { path: `${DATA_DIR}/.gitignore`, description: 'Keeps run evidence (screenshots, traces) out of git', exists: fs.existsSync(path.join(abs, DATA_DIR, '.gitignore')) },
    ],
    config: starterConfig(name, baseURL),
  };
}

/** Creates the starter files. Refuses to overwrite an existing configuration. */
export function applyInit(dir: string, opts: { name?: string; baseURL?: string } = {}): InitPlan {
  const abs = path.resolve(dir);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
    throw new KiroProofError('PROJECT_NOT_FOUND', `Directory not found: ${abs}`);
  }
  const plan = planInit(abs, opts);
  if (plan.files[0]!.exists) {
    throw new KiroProofError('CONFIG_EXISTS', `${CONFIG_FILE} already exists in ${abs}`, 'KiroProof never overwrites an existing configuration. Edit it directly.');
  }
  const parsed = configSchema.safeParse(plan.config);
  if (!parsed.success) {
    throw new KiroProofError('INVALID_INPUT', 'Invalid init options', formatIssues(parsed.error).map((i) => `${i.path}: ${i.message}`).join('\n'));
  }
  writeFileAtomic(path.join(abs, CONFIG_FILE), JSON.stringify(plan.config, null, 2) + '\n');
  if (!plan.files[1]!.exists) writeFileAtomic(path.join(abs, DATA_DIR, '.gitignore'), 'runs/\n');
  return plan;
}

export interface RequirementSourceCandidate {
  path: string;
  kind: 'kiro-spec' | 'markdown';
  imported: boolean;
}

/**
 * Well-known requirement files inside a project: every Kiro spec (`.kiro/specs/<name>/requirements.md`)
 * plus a top-level or docs/ requirements.md. Symlinks are ignored; nothing outside the project is read.
 */
export function findRequirementSources(dir: string, alreadyImported: string[] = []): RequirementSourceCandidate[] {
  const root = path.resolve(dir);
  const out: RequirementSourceCandidate[] = [];
  const have = new Set(alreadyImported.map((s) => s.replace(/\\/g, '/')));
  const isFile = (rel: string) => {
    try {
      const st = fs.lstatSync(path.join(root, rel));
      return st.isFile() && !st.isSymbolicLink();
    } catch {
      return false;
    }
  };
  const specs = path.join(root, '.kiro', 'specs');
  let specDirs: fs.Dirent[] = [];
  try {
    specDirs = fs.readdirSync(specs, { withFileTypes: true }).filter((d) => d.isDirectory());
  } catch {
    /* no Kiro specs */
  }
  for (const d of specDirs.sort((a, b) => a.name.localeCompare(b.name)).slice(0, 100)) {
    const rel = `.kiro/specs/${d.name}/requirements.md`;
    if (isFile(rel)) out.push({ path: rel, kind: 'kiro-spec', imported: have.has(rel) });
  }
  for (const rel of ['requirements.md', 'REQUIREMENTS.md', 'docs/requirements.md']) {
    if (isFile(rel) && !out.some((o) => o.path.toLowerCase() === rel.toLowerCase())) out.push({ path: rel, kind: 'markdown', imported: have.has(rel) });
  }
  return out;
}
