import type { RunReport } from '@kiroproof/core';

/** Only HTTPS endpoints, or plain HTTP on this machine (for local testing). */
export function webhookAllowed(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname));
  } catch {
    return false;
  }
}

export function notificationPayload(r: RunReport): { text: string; kiroproof: Record<string, unknown> } {
  const icon = r.status === 'passed' ? '✅' : r.status === 'cancelled' ? '⏹' : '❌';
  const failing = r.tests.filter((t) => t.status === 'failed' || t.status === 'error').map((t) => t.id);
  const text = `${icon} KiroProof · ${r.project.name}: ${r.status.toUpperCase()} — ${r.summary.passed}/${r.summary.total} tests passed, ${r.coverage.verified}/${r.coverage.requirementsTotal} requirements verified${failing.length ? `. Failing: ${failing.slice(0, 10).join(', ')}` : ''} (run ${r.runId})`;
  return { text, kiroproof: { runId: r.runId, status: r.status, summary: r.summary, coverage: r.coverage, failingTests: failing, trigger: r.trigger, source: r.source ?? null } };
}

/** Sends the run summary. Never throws: a notification problem must not change the run result. */
export async function sendNotification(url: string, r: RunReport, log: (level: 'info' | 'warn', msg: string) => void): Promise<boolean> {
  const host = (() => { try { return new URL(url).host; } catch { return 'invalid URL'; } })();
  if (!webhookAllowed(url)) {
    log('warn', `Notification not sent: webhook must be https (or http on localhost), got ${host}`);
    return false;
  }
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(notificationPayload(r)), signal: AbortSignal.timeout(5000) });
    log(res.ok ? 'info' : 'warn', `Notification to ${host}: HTTP ${res.status}`);
    return res.ok;
  } catch (e) {
    log('warn', `Notification to ${host} failed: ${(e as Error).message}`);
    return false;
  }
}
