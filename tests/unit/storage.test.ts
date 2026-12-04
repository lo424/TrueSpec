import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyInit, applyRetention, findRequirementSources, latestReport, listRuns, loadProject, newRunId, planInit, readReport, updateConfig, upsertRequirement, writeJsonAtomic,
} from '@kiroproof/core';
import { tmpDir } from '../helpers.js';
import { report, testResult } from './fixtures.js';

function writeRun(dir: string, id: string, status: 'passed' | 'failed' = 'passed') {
  writeJsonAtomic(path.join(dir, '.kiroproof', 'runs', id, 'report.json'), report(id, [testResult('T1', status)], { status }));
}

describe('init', () => {
  it('plans without writing, then refuses to overwrite', () => {
    const dir = tmpDir();
    const plan = planInit(dir, { baseURL: 'http://localhost:5000' });
    expect(plan.files.map((f) => f.path)).toEqual(['kiroproof.config.json', '.kiroproof/.gitignore']);
    expect(fs.existsSync(path.join(dir, 'kiroproof.config.json'))).toBe(false);
    applyInit(dir, { baseURL: 'http://localhost:5000' });
    expect(loadProject(dir).valid).toBe(true);
    expect(() => applyInit(dir)).toThrow(/already exists/);
  });
});

describe('config editing', () => {
  it('validates before writing and leaves the file untouched on invalid edits', () => {
    const dir = tmpDir();
    applyInit(dir);
    const before = fs.readFileSync(path.join(dir, 'kiroproof.config.json'), 'utf8');
    expect(() => updateConfig(dir, (raw) => { raw.baseURL = 'not a url'; })).toThrow(/invalid/);
    expect(fs.readFileSync(path.join(dir, 'kiroproof.config.json'), 'utf8')).toBe(before);
  });

  it('upserts requirements and preserves existing tests', () => {
    const dir = tmpDir();
    applyInit(dir);
    upsertRequirement(dir, { id: 'REQ-001', title: 'Renamed', description: 'd', category: 'navigation', priority: 'low' });
    upsertRequirement(dir, { id: 'REQ-002', title: 'New', description: '', category: 'functional', priority: 'medium' });
    const p = loadProject(dir);
    expect(p.requirements.find((r) => r.id === 'REQ-001')!.tests).toHaveLength(1);
    expect(p.requirements.find((r) => r.id === 'REQ-001')!.title).toBe('Renamed');
    expect(p.requirements).toHaveLength(2);
  });

  it('reports invalid config issues instead of throwing', () => {
    const dir = tmpDir();
    fs.writeFileSync(path.join(dir, 'kiroproof.config.json'), '{ "name": "x", "baseURL": 5 }');
    const p = loadProject(dir);
    expect(p.valid).toBe(false);
    expect(p.issues.some((i) => i.path === 'baseURL')).toBe(true);
    fs.writeFileSync(path.join(dir, 'kiroproof.config.json'), '{ broken');
    expect(loadProject(dir).issues[0]!.message).toMatch(/Invalid JSON/);
  });
});

describe('run storage', () => {
  it('generates sortable unique run IDs', () => {
    const a = newRunId(new Date('2026-12-02T10:15:00Z'));
    expect(a).toMatch(/^RUN-20261202-101500-[a-z0-9]{4}$/);
  });

  it('lists corrupted runs without crashing and skips them for "latest"', () => {
    const dir = tmpDir();
    writeRun(dir, 'RUN-20261201-000000-aaaa', 'failed');
    const bad = path.join(dir, '.kiroproof', 'runs', 'RUN-20261201-000100-bbbb');
    fs.mkdirSync(bad, { recursive: true });
    fs.writeFileSync(path.join(bad, 'report.json'), '{ truncated');
    const runs = listRuns(dir);
    expect(runs[0]!.corrupted).toBe(true);
    expect(latestReport(dir)!.runId).toBe('RUN-20261201-000000-aaaa');
    expect(() => readReport(dir, 'RUN-20261201-000100-bbbb')).toThrow(/corrupted/);
  });

  it('applies retention newest-first', () => {
    const dir = tmpDir();
    for (const id of ['RUN-20261201-000000-aaaa', 'RUN-20261201-000100-bbbb', 'RUN-20261201-000200-cccc']) writeRun(dir, id);
    expect(applyRetention(dir, 2)).toEqual(['RUN-20261201-000000-aaaa']);
    expect(listRuns(dir).map((r) => r.runId)).toEqual(['RUN-20261201-000200-cccc', 'RUN-20261201-000100-bbbb']);
  });
});

describe('acceptance criteria links', () => {
  it('warns when a test points at a criterion the requirement does not have', () => {
    const dir = tmpDir();
    fs.writeFileSync(path.join(dir, 'kiroproof.config.json'), JSON.stringify({
      name: 'Criteria', baseURL: 'http://localhost:5000',
      requirements: [{ id: 'REQ-001', title: 'Login', acceptanceCriteria: ['shows an error for a wrong password'], tests: [
        { id: 'TEST-001', name: 'wrong password', criteria: [1, 3], steps: [{ action: 'navigate', path: '/' }] },
      ] }],
    }));
    const p = loadProject(dir);
    expect(p.valid).toBe(true);
    expect(p.importWarnings).toEqual(['TEST-001: criteria 3 not found — REQ-001 has 1 acceptance criteria']);
  });
});

describe('requirement source discovery', () => {
  it('finds Kiro specs and a top-level requirements.md, and marks imported ones', () => {
    const dir = tmpDir();
    fs.mkdirSync(path.join(dir, '.kiro', 'specs', 'login'), { recursive: true });
    fs.mkdirSync(path.join(dir, '.kiro', 'specs', 'empty'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.kiro', 'specs', 'login', 'requirements.md'), '### Requirement 1: Login');
    fs.writeFileSync(path.join(dir, 'requirements.md'), '## REQ-001: x');
    expect(findRequirementSources(dir, ['requirements.md'])).toEqual([
      { path: '.kiro/specs/login/requirements.md', kind: 'kiro-spec', imported: false },
      { path: 'requirements.md', kind: 'markdown', imported: true },
    ]);
    expect(findRequirementSources(tmpDir())).toEqual([]);
  });
});

describe('verification records', () => {
  it('detects edits to report.json after the run finished', async () => {
    const { reportIntegrity, sha256File } = await import('@kiroproof/core');
    const dir = tmpDir('kp-integrity-');
    const file = path.join(dir, 'report.json');
    fs.writeFileSync(file, '{"status":"failed"}');
    const digest = sha256File(file);
    expect(reportIntegrity(dir, digest)).toBe('intact');
    expect(reportIntegrity(dir, undefined)).toBe('unrecorded');
    fs.writeFileSync(file, '{"status":"passed"}');
    expect(reportIntegrity(dir, digest)).toBe('modified');
  });

  it('records no git source outside a repository, and commit/branch inside one', async () => {
    const { gitSource } = await import('@kiroproof/core');
    expect(gitSource(tmpDir('kp-nogit-'))).toBeUndefined();
    const here = gitSource(process.cwd());
    if (here) {
      expect(here.commit).toMatch(/^[0-9a-f]{40,64}$/);
      expect(typeof here.dirty).toBe('boolean');
    }
  });
});
