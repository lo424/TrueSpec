import type { ChildProcess } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from '@kiroproof/server';
import { copyExample, freePort, startExample, tmpDir } from '../helpers.js';

let app: Awaited<ReturnType<typeof createServer>>;
let proc: ChildProcess, dir: string, id: string;
const H = { host: 'localhost:4317', 'content-type': 'application/json' };
const get = (url: string, headers: Record<string, string> = { host: 'localhost:4317' }) => app.inject({ method: 'GET', url, headers });
const post = (url: string, body: unknown = {}, headers: Record<string, string> = H) => app.inject({ method: 'POST', url, headers, payload: JSON.stringify(body) });

beforeAll(async () => {
  const port = await freePort();
  dir = copyExample('buggy', port);
  proc = await startExample(dir, port);
  app = await createServer({});
});
afterAll(async () => {
  await app.close();
  proc.kill();
});

describe('local security guard', () => {
  it('rejects non-loopback Host headers (DNS rebinding)', async () => {
    expect((await get('/api/health', { host: 'evil.example.com' })).statusCode).toBe(403);
    expect((await get('/api/health', { host: '127.0.0.1:4317' })).statusCode).toBe(200);
  });
  it('rejects cross-origin requests', async () => {
    expect((await get('/api/state', { host: 'localhost', origin: 'https://evil.example' })).statusCode).toBe(403);
    expect((await get('/api/state', { host: 'localhost', origin: 'http://localhost:5173' })).statusCode).toBe(200);
  });
  it('requires JSON for state-changing requests (blocks form-based CSRF)', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/projects', headers: { host: 'localhost', 'content-type': 'application/x-www-form-urlencoded' }, payload: 'path=/' });
    expect(r.statusCode).toBe(415);
  });
  it('refuses filesystem roots and missing folders as projects', async () => {
    expect((await post('/api/projects', { path: process.platform === 'win32' ? 'C:\\' : '/' })).statusCode).toBe(403);
    expect((await post('/api/projects', { path: tmpDir() + '-missing' })).statusCode).toBe(404);
  });
});

describe('project and run API', () => {
  it('adds a project and exposes requirements with criteria and ambiguity analysis', async () => {
    const r = await post('/api/projects', { path: dir });
    expect(r.statusCode).toBe(200);
    id = r.json().id;
    const d = (await get(`/api/projects/${id}`)).json();
    expect(d.valid).toBe(true);
    expect(d.project.name).toBe('Student Assignment Dashboard');
    expect(d.requirements).toHaveLength(10);
    // REQ-010 was rewritten with measurable targets, so it must no longer be flagged (ambiguity rules are unit-tested).
    const r10 = d.requirements.find((q: { id: string }) => q.id === 'REQ-010');
    expect(r10.ambiguities).toEqual([]);
    expect(r10.criteria.map((c: { testIds: string[] }) => c.testIds)).toEqual([['TEST-013'], ['TEST-014'], ['TEST-015']]);
  });

  it('starts a run, prevents concurrent runs, and stores the report', async () => {
    const r = await post(`/api/projects/${id}/runs`, { testIds: ['TEST-001', 'TEST-007'] });
    expect(r.statusCode).toBe(200);
    const { runId } = r.json();
    expect((await post(`/api/projects/${id}/runs`, {})).statusCode).toBe(409);
    for (let i = 0; i < 100 && app.runs.get(id); i++) await new Promise((res) => setTimeout(res, 200));
    const rep = (await get(`/api/projects/${id}/runs/${runId}`)).json();
    expect(rep.status).toBe('failed');
    expect(rep.tests.find((t: { id: string }) => t.id === 'TEST-007').status).toBe('failed');

    const shot = rep.tests.find((t: { id: string }) => t.id === 'TEST-007').evidence.find((e: { type: string }) => e.type === 'screenshot');
    const img = await get(`/api/projects/${id}/runs/${runId}/files/${shot.path}`);
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    const html = await get(`/api/projects/${id}/runs/${runId}/files/report.html`);
    expect(html.headers['content-security-policy']).toContain("default-src 'none'");

    expect((await get(`/api/projects/${id}/runs/${runId}/files/..%2F..%2F..%2Fkiroproof.config.json`)).statusCode).toBeGreaterThanOrEqual(400);
    expect((await get(`/api/projects/${id}/runs/..%2F..%2Fsecret`)).statusCode).toBe(400);
  });

  it('validates input and returns structured errors', async () => {
    const r = await post(`/api/projects/${id}/runs`, { testIds: ['../../x'] });
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe('INVALID_INPUT');
    expect((await get('/api/projects/unknown')).json().error.code).toBe('PROJECT_NOT_APPROVED');
    expect((await post(`/api/projects/${id}/import/preview`, { path: '../../../etc/passwd' })).statusCode).toBe(403);
  });

  it('previews imports and generates suggestions without modifying files', async () => {
    const pv = (await post(`/api/projects/${id}/import/preview`, { path: 'requirements.md' })).json();
    expect(pv.format).toBe('kiroproof-markdown');
    const s = (await post(`/api/projects/${id}/requirements/REQ-010/suggestions`)).json();
    expect(s.suggestions[0].suggested).toBe(true);
  });
});

describe('team mode: audit log and read-only viewer', () => {
  it('records state-changing requests in the audit log', async () => {
    await post('/api/preferences', { defaultHeadless: true }, { ...H, 'content-type': 'application/json' }).catch(() => undefined);
    await app.inject({ method: 'PUT', url: '/api/preferences', headers: { ...H, 'content-type': 'application/json' }, payload: JSON.stringify({ defaultHeadless: true }) });
    const audit = (await get('/api/audit')).json() as { readOnly: boolean; entries: { action: string; result: number; source: string; user: string }[] };
    expect(audit.readOnly).toBe(false);
    const e = audit.entries.find((x) => x.action === 'PUT /api/preferences');
    expect(e).toMatchObject({ source: 'dashboard', result: 200 });
    expect(e!.user.length).toBeGreaterThan(0);
  });

  it('refuses every change in read-only mode but still serves data', async () => {
    const viewer = await createServer({ readOnly: true });
    const res = await viewer.inject({ method: 'PUT', url: '/api/preferences', headers: { host: 'localhost:4317', 'content-type': 'application/json' }, payload: '{"defaultHeadless":false}' });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.message).toMatch(/read-only/);
    expect((await viewer.inject({ method: 'GET', url: '/api/state', headers: { host: 'localhost:4317' } })).statusCode).toBe(200);
    expect((await viewer.inject({ method: 'GET', url: '/api/audit', headers: { host: 'localhost:4317' } })).json().readOnly).toBe(true);
    await viewer.close();
  });
});
