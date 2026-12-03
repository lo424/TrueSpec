import path from 'node:path';
import fs from 'node:fs';
import type { ChildProcess } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '@kiroproof/mcp-server';
import { readMcpActivity } from '@kiroproof/core';
import { copyExample, freePort, startExample, tmpDir } from '../helpers.js';

let port: number, dir: string, proc: ChildProcess, client: Client;
type Res = { content: { type: string; text?: string; data?: string; mimeType?: string }[]; isError?: boolean };
const call = async (name: string, args: Record<string, unknown> = {}) => (await client.callTool({ name, arguments: args })) as Res;
const json = (r: Res) => JSON.parse(r.content[0]!.text!.slice(r.content[0]!.text!.indexOf('\n\n') + 2));

beforeAll(async () => {
  port = await freePort();
  dir = copyExample('buggy', port);
  proc = await startExample(dir, port);
  const server = createMcpServer({ projects: [dir], includeRegistry: false });
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '1' });
  await Promise.all([server.connect(a), client.connect(b)]);
});
afterAll(async () => {
  await client.close();
  proc.kill();
});

describe('KiroProof MCP server', () => {
  it('lists the documented tools', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['compare_runs', 'get_failure_evidence', 'get_latest_report', 'get_project_status', 'get_test_details', 'list_requirements', 'record_repair_attempt', 'run_verification']);
  });

  it('runs the full repair loop: fail → evidence → record fix → rerun → verified', async () => {
    const run1 = await call('run_verification', { label: 'before fix' });
    expect(run1.isError).toBeFalsy();
    const r1 = json(run1);
    expect(r1.status).toBe('failed');
    expect(r1.failures.map((f: { testId: string }) => f.testId).sort()).toEqual(['TEST-003', 'TEST-007', 'TEST-008']);

    const ev = await call('get_failure_evidence', { testId: 'TEST-007' });
    const evData = json(ev);
    expect(evData.failure.actual).toBe('no matching element on the page');
    expect(evData.reproduction.length).toBeGreaterThan(3);
    const img = ev.content.find((c) => c.type === 'image');
    expect(img?.mimeType).toBe('image/png');
    expect(Buffer.from(img!.data!, 'base64').subarray(1, 4).toString()).toBe('PNG');

    const details = json(await call('get_test_details', { testId: 'TEST-007' }));
    expect(details.requirement.id).toBe('REQ-006');

    const rec = await call('record_repair_attempt', { runId: r1.runId, testId: 'TEST-007', summary: 'saveAssignments wrote to a different localStorage key than loadAssignments read', files: ['public/js/store.js'] });
    expect(rec.isError).toBeFalsy();
    expect(json(await call('get_project_status')).repairs[0].outcome).toBe('pending');

    // The "agent" fixes the code (outside KiroProof), then re-verifies.
    fs.copyFileSync(path.join(dir, 'demo', 'store.reference.js'), path.join(dir, 'public', 'js', 'store.js'));
    const r2 = json(await call('run_verification', { label: 'after fix' }));
    expect(r2.status).toBe('passed');

    const status = json(await call('get_project_status'));
    expect(status.repairs[0]).toMatchObject({ testId: 'TEST-007', outcome: 'verified-passing', verifiedByRunId: r2.runId });
    const cmp = json(await call('compare_runs'));
    expect(cmp.newlyPassing.map((x: { testId: string }) => x.testId).sort()).toEqual(['TEST-003', 'TEST-007', 'TEST-008']);
  });

  it('refuses unapproved projects and path tricks', async () => {
    for (const project of [tmpDir(), path.join(dir, '..'), '../../etc', 'C:\\Windows']) {
      const r = await call('list_requirements', { project });
      expect(r.isError).toBe(true);
      expect(r.content[0]!.text).toMatch(/PROJECT_NOT_APPROVED/);
    }
  });

  it('validates arguments and returns structured errors', async () => {
    const bad = await call('get_test_details', { testId: '../../x' });
    expect(bad.isError).toBe(true);
    const badRun = await call('get_test_details', { testId: 'TEST-001', runId: '../../../secrets' });
    expect(badRun.isError).toBe(true);
    expect(badRun.content[0]!.text).toMatch(/INVALID_INPUT/);
    const missing = await call('get_test_details', { testId: 'NOPE-1' });
    expect(missing.content[0]!.text).toMatch(/TEST_NOT_FOUND/);
  });

  it('never returns environment variables', async () => {
    process.env.KIROPROOF_CANARY = 'canary-value-987';
    const texts = (await Promise.all(['get_project_status', 'list_requirements', 'get_latest_report'].map((t) => call(t)))).map((r) => JSON.stringify(r));
    for (const t of texts) expect(t).not.toContain('canary-value-987');
  });
  it('records each tool call with the client name, run ID and result line (for the Integrations page)', async () => {
    const res = await call('get_latest_report');
    const latest = readMcpActivity()[0]!;
    expect(latest.tool).toBe('get_latest_report');
    expect(latest.client).toBe('test 1');
    expect(latest.ok).toBe(!res.isError);
    if (!res.isError) {
      expect(latest.result).toBe(res.content[0]!.text!.split('\n')[0]);
      expect(latest.runId).toMatch(/^RUN-\d{8}-\d{6}-[0-9a-f]{4}$/);
    }
  });

});
