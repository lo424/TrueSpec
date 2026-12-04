import fs from 'node:fs';
import path from 'node:path';
import { resolveInside, type RunReport } from '@kiroproof/core';
import { runVerification } from './runner.js';

export interface Mutant {
  id: number;
  line: number;
  operator: string;
  original: string;
  mutated: string;
  /** Full mutated source. */
  source: string;
}

/** Deterministic, behaviour-changing edits; each mutant changes exactly one occurrence. */
const OPERATORS: { name: string; re: RegExp; to: string }[] = [
  { name: '=== → !==', re: /===/g, to: '!==' },
  { name: '!== → ===', re: /!==/g, to: '===' },
  { name: '> → >=', re: /(?<![=>-])>(?![=>])/g, to: '>=' },
  { name: '< → <=', re: /(?<![<])<(?![=<])/g, to: '<=' },
  { name: '&& → ||', re: /&&/g, to: '||' },
  { name: '|| → &&', re: /\|\|/g, to: '&&' },
  { name: 'remove .trim()', re: /\.trim\(\)/g, to: '' },
  { name: 'true → false', re: /\btrue\b/g, to: 'false' },
  { name: 'false → true', re: /\bfalse\b/g, to: 'true' },
  { name: 'drop negation', re: /!(?=[A-Za-z_(])/g, to: '' },
];

/** Skips comments and string literals well enough for plain JS/TS sources (line-based). */
function codeRanges(line: string): [number, number][] {
  const out: [number, number][] = [];
  let start = 0;
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) {
        quote = null;
        start = i + 1;
      }
      continue;
    }
    if (c === '/' && line[i + 1] === '/') {
      out.push([start, i]);
      return out;
    }
    if (c === '"' || c === "'" || c === '`') {
      out.push([start, i]);
      quote = c;
    }
  }
  if (!quote) out.push([start, line.length]);
  return out;
}

export function generateMutants(source: string, limit = 25): Mutant[] {
  const lines = source.split('\n');
  const mutants: Mutant[] = [];
  let inBlockComment = false;
  for (let ln = 0; ln < lines.length && mutants.length < limit; ln++) {
    const line = lines[ln]!;
    const trimmed = line.trim();
    if (inBlockComment) {
      if (trimmed.includes('*/')) inBlockComment = false;
      continue;
    }
    if (trimmed.startsWith('/*')) {
      if (!trimmed.includes('*/')) inBlockComment = true;
      continue;
    }
    if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('import ')) continue;
    const ranges = codeRanges(line);
    for (const op of OPERATORS) {
      op.re.lastIndex = 0;
      for (let m = op.re.exec(line); m && mutants.length < limit; m = op.re.exec(line)) {
        if (!ranges.some(([a, b]) => m!.index >= a && m!.index < b)) continue;
        const mutatedLine = line.slice(0, m.index) + op.to + line.slice(m.index + m[0].length);
        const copy = [...lines];
        copy[ln] = mutatedLine;
        mutants.push({ id: mutants.length + 1, line: ln + 1, operator: op.name, original: trimmed, mutated: mutatedLine.trim(), source: copy.join('\n') });
      }
    }
  }
  return mutants;
}

export interface MutantResult extends Omit<Mutant, 'source'> {
  /** killed: at least one test failed with the mutant in place (good). survived: every test still passed. */
  outcome: 'killed' | 'survived' | 'error';
  runId: string;
  failingTests: string[];
}

export interface MutationReport {
  file: string;
  baselineRunId: string;
  mutants: MutantResult[];
  killed: number;
  survived: number;
  /** killed ÷ (killed + survived) */
  score: number;
}

/**
 * Runs the suite once per mutant with that mutant written into `file`, then restores the original — always, even on
 * errors or cancellation. Requires a green baseline first: mutants are only meaningful against passing tests.
 * The app must pick up file changes without a rebuild (e.g. a dev server or static files).
 */
export async function runMutationTesting(opts: { projectDir: string; file: string; limit?: number; signal?: AbortSignal; onProgress?: (msg: string) => void; settleMs?: number }): Promise<MutationReport> {
  const projectDir = path.resolve(opts.projectDir);
  const abs = resolveInside(projectDir, opts.file);
  const original = fs.readFileSync(abs, 'utf8');
  const backupDir = path.join(projectDir, '.kiroproof', 'mutation-backup');
  fs.mkdirSync(backupDir, { recursive: true });
  const backup = path.join(backupDir, path.basename(abs));
  fs.writeFileSync(backup, original);
  const say = opts.onProgress ?? (() => undefined);
  const restore = () => {
    if (fs.readFileSync(abs, 'utf8') !== original) fs.writeFileSync(abs, original);
  };
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  try {
    const base = await runVerification({ projectDir, trigger: 'cli', label: 'mutation baseline', ...(opts.signal ? { signal: opts.signal } : {}) });
    if (base.status !== 'passed') throw new Error(`The suite must pass before mutation testing (baseline ${base.runId} is ${base.status}).`);
    const mutants = generateMutants(original, opts.limit ?? 15);
    const results: MutantResult[] = [];
    for (const m of mutants) {
      if (opts.signal?.aborted) break;
      fs.writeFileSync(abs, m.source);
      await sleep(opts.settleMs ?? 150);
      let r: RunReport;
      try {
        r = await runVerification({ projectDir, trigger: 'cli', label: `mutant #${m.id} line ${m.line}: ${m.operator}`, ...(opts.signal ? { signal: opts.signal } : {}) });
      } finally {
        restore();
      }
      // Mutant runs are synthetic: keep their evidence, but out of the project's run history and analytics.
      const from = path.join(projectDir, '.kiroproof', 'runs', r.runId);
      const toDir = path.join(projectDir, '.kiroproof', 'mutation-runs');
      fs.mkdirSync(toDir, { recursive: true });
      try {
        fs.renameSync(from, path.join(toDir, r.runId));
      } catch {
        /* leave it in place if the move fails */
      }
      const failing = r.tests.filter((t) => t.status === 'failed' || t.status === 'error').map((t) => t.id);
      const outcome: MutantResult['outcome'] = r.status === 'error' || r.status === 'cancelled' ? 'error' : failing.length ? 'killed' : 'survived';
      const { source: _s, ...rest } = m;
      results.push({ ...rest, outcome, runId: r.runId, failingTests: failing });
      say(`mutant #${m.id} (line ${m.line}, ${m.operator}): ${outcome}${failing.length ? ` by ${failing.join(', ')}` : ''}`);
    }
    const killed = results.filter((x) => x.outcome === 'killed').length;
    const survived = results.filter((x) => x.outcome === 'survived').length;
    return { file: path.relative(projectDir, abs).split(path.sep).join('/'), baselineRunId: base.runId, mutants: results, killed, survived, score: killed + survived ? killed / (killed + survived) : 0 };
  } finally {
    restore();
    fs.rmSync(backup, { force: true });
  }
}
