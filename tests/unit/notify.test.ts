import http from 'node:http';
import { describe, expect, it } from 'vitest';
import { notificationPayload, webhookAllowed } from '@kiroproof/verification-engine';
import { report, testResult } from './fixtures.js';

describe('webhook notifications', () => {
  it('only allows https, or http on this machine', () => {
    expect(webhookAllowed('https://hooks.slack.com/services/x')).toBe(true);
    expect(webhookAllowed('http://127.0.0.1:9999/hook')).toBe(true);
    expect(webhookAllowed('http://example.com/hook')).toBe(false);
    expect(webhookAllowed('file:///etc/passwd')).toBe(false);
    expect(webhookAllowed('not a url')).toBe(false);
  });

  it('builds a Slack-compatible summary from the real report', () => {
    const r = report('RUN-20261201-000000-dddd', [testResult('T1', 'passed'), testResult('T2', 'failed')], { status: 'failed' });
    const p = notificationPayload(r);
    expect(p.text).toMatch(/FAILED/);
    expect(p.text).toContain('Failing: T2');
    expect(p.kiroproof).toMatchObject({ runId: 'RUN-20261201-000000-dddd', failingTests: ['T2'] });
  });

  it('posts to a local webhook when a run ends in a configured status', async () => {
    const { sendNotification } = await import('../../packages/verification-engine/dist/notify.js');
    let body = '';
    const srv = http.createServer((req, res) => { req.on('data', (d) => (body += d)); req.on('end', () => res.end('ok')); });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
    const port = (srv.address() as { port: number }).port;
    const logs: string[] = [];
    const ok = await sendNotification(`http://127.0.0.1:${port}/hook`, report('RUN-20261201-000000-eeee', [testResult('T1', 'passed')]), (_l: string, m: string) => logs.push(m));
    srv.close();
    expect(ok).toBe(true);
    expect(JSON.parse(body).kiroproof.runId).toBe('RUN-20261201-000000-eeee');
    expect(logs[0]).toMatch(/HTTP 200/);
  });
});
