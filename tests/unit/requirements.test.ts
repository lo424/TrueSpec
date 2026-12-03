import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { detectFormat, findAmbiguities, inferCategory, parseRequirementsSource, suggestTests } from '@kiroproof/core';
import { exampleDir, repoRoot } from '../helpers.js';

describe('requirement parsing', () => {
  it('parses KiroProof Markdown with metadata, criteria and source lines', () => {
    const r = parseRequirementsSource('requirements.md', fs.readFileSync(path.join(exampleDir, 'requirements.md'), 'utf8'));
    expect(r.format).toBe('kiroproof-markdown');
    expect(r.requirements).toHaveLength(10);
    const req2 = r.requirements.find((x) => x.id === 'REQ-002')!;
    expect(req2.category).toBe('validation');
    expect(req2.priority).toBe('high');
    expect(req2.acceptanceCriteria).toHaveLength(2);
    expect(req2.source).toMatch(/^requirements\.md:\d+$/);
    expect(r.requirements.find((x) => x.id === 'REQ-006')!.priority).toBe('critical');
  });

  it('parses a Kiro spec requirements.md (EARS acceptance criteria)', () => {
    const file = path.join(repoRoot, '.kiro', 'specs', 'kiroproof-mvp', 'requirements.md');
    const r = parseRequirementsSource('.kiro/specs/kiroproof-mvp/requirements.md', fs.readFileSync(file, 'utf8'));
    expect(r.format).toBe('kiro-spec');
    expect(r.requirements.length).toBeGreaterThanOrEqual(10);
    expect(r.requirements[0]!.id).toBe('SPEC-1');
    expect(r.requirements[0]!.acceptanceCriteria.some((c) => c.startsWith('WHEN'))).toBe(true);
  });

  it('parses JSON requirement files and warns that embedded tests are ignored', () => {
    const r = parseRequirementsSource('reqs.json', JSON.stringify({ requirements: [{ id: 'R-1', title: 'x', tests: [{ id: 'T1', name: 'n', steps: [{ action: 'reload' }] }] }] }));
    expect(r.requirements[0]!.id).toBe('R-1');
    expect(r.warnings.join(' ')).toMatch(/ignored/);
  });

  it('rejects unsupported documents instead of guessing', () => {
    expect(() => detectFormat('notes.md', '# Just some notes\nMake it good.')).toThrow(/supported/);
    expect(() => parseRequirementsSource('bad.json', '{nope')).toThrow(/valid JSON/);
  });

  it('flags duplicate IDs in a source', () => {
    const r = parseRequirementsSource('r.md', '## REQ-1: A\ntext\n## REQ-1: B\ntext');
    expect(r.requirements).toHaveLength(1);
    expect(r.warnings[0]).toMatch(/Duplicate/);
  });
});

describe('ambiguity detection', () => {
  it('flags unmeasurable language', () => {
    const a = findAmbiguities('The dashboard should feel fast and user-friendly.');
    expect(a.map((x) => x.term.toLowerCase())).toEqual(expect.arrayContaining(['fast', 'user-friendly']));
  });
  it('accepts measurable performance targets', () => {
    expect(findAmbiguities('The list renders within 500 ms of load (fast).')).toHaveLength(0);
  });
  it('does not flag concrete requirements', () => {
    expect(findAmbiguities('An empty title is rejected with the message "Title is required."')).toHaveLength(0);
  });
});

describe('suggestions', () => {
  it('infers categories from wording', () => {
    expect(inferCategory('Data persists after refresh')).toBe('persistence');
    expect(inferCategory('Invalid email is rejected')).toBe('validation');
  });
  it('produces template tests with TODO placeholders and unique IDs', () => {
    const s = suggestTests({ id: 'REQ-6', title: 'Persistence', category: 'persistence' }, ['REQ-6-T1']);
    expect(s[0]!.id).toBe('REQ-6-T2');
    expect(s[0]!.suggested).toBe(true);
    expect(JSON.stringify(s[0]!.steps)).toContain('TODO');
    expect(s[0]!.steps.some((x) => x.action === 'reload')).toBe(true);
  });
});
