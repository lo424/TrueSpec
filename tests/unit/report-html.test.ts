import { describe, expect, it } from 'vitest';
import { renderHtmlReport, renderJUnit, renderMarkdownSummary } from '@kiroproof/report-generator';
import { report, testResult } from './fixtures.js';

describe('HTML report', () => {
  const r = report('RUN-20261201-000000-aaaa', [
    testResult('T1', 'failed', {
      name: '<script>alert(1)</script>',
      failure: { stepIndex: 0, action: 'click', stepSummary: 'click #x', message: 'boom', expected: 'a', actual: 'b', url: 'http://localhost:1/', kind: 'assertion', transient: false },
      evidence: [{ id: 'e1', type: 'screenshot', runId: 'RUN-20261201-000000-aaaa', testId: 'T1', path: 'screenshots/a.png', contentType: 'image/png', createdAt: 'now', description: 'failure shot' }],
      reproduction: ['Open the app'],
    }),
  ]);

  it('is self-contained and escapes user-controlled text', () => {
    const html = renderHtmlReport(r, { readEvidence: () => Buffer.from([0x89, 0x50, 0x4e, 0x47]) });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('data:image/png;base64,');
    expect(html).not.toMatch(/<link[^>]+href="http/);
    expect(html).not.toMatch(/<script/);
    expect(html).toContain('Failed at step 1');
    expect(html).toContain('not proof the whole application is correct');
  });

  it('degrades gracefully when evidence files are missing', () => {
    const html = renderHtmlReport(r, { readEvidence: () => null });
    expect(html).toContain('file unavailable');
  });
});

describe('JUnit XML', () => {
  const r = report('RUN-20261201-000000-bbbb', [
    testResult('T1', 'passed'),
    testResult('T2', 'failed', {
      name: 'title <"&"> check\u0007',
      failure: { stepIndex: 2, action: 'expectText', stepSummary: 'expect text', message: 'Expected "a" & got <b>', expected: 'a', actual: '<b>', kind: 'assertion', transient: false },
      reproduction: ['Open the app', 'Refresh'],
    }),
    testResult('T3', 'skipped', { skipReason: 'draft' }),
    testResult('T4', 'not-run'),
    testResult('T5', 'error', { failure: { stepIndex: 0, action: 'navigate', stepSummary: 'go', message: 'unreachable', kind: 'navigation', transient: true } }),
  ]);
  const out = renderJUnit(r);

  it('reports failures, errors and skips with correct counts, never folding skipped/not-run into passed', () => {
    expect(out).toContain('tests="5" failures="1" errors="1" skipped="2"');
    expect(out).toMatch(/<testcase classname="REQ-1" name="T1: Test T1" time="0.010"\/>/);
    expect(out).toContain('<skipped message="draft"/>');
    expect(out).toContain('<skipped message="not run"/>');
    expect(out).toContain('<error message="unreachable" type="navigation">');
  });

  it('escapes XML and strips control characters', () => {
    expect(out).toContain('name="T2: title &lt;&quot;&amp;&quot;&gt; check"');
    expect(out).toContain('Actual: &lt;b&gt;');
    expect(out).toContain('Step 3: expect text');
    expect(out).not.toContain('\u0007');
    expect(out).not.toMatch(/<b>/);
  });
});

describe('Markdown summary', () => {
  it('lists failures and escapes table-breaking characters', () => {
    const r = report('RUN-20261201-000000-cccc', [
      testResult('T1', 'failed', { name: 'a | b <img src=x>', failure: { stepIndex: 0, action: 'click', stepSummary: 'click [x]', message: 'm', expected: 'one\ntwo', actual: '`x`', kind: 'assertion', transient: false } }),
    ], { status: 'failed' });
    const out = renderMarkdownSummary(r);
    expect(out).toContain('## KiroProof · ❌ failed');
    expect(out).toContain('| `T1` a \\| b \\<img src=x\\> | REQ-1 | 1. click \\[x\\] | one two | \\`x\\` |');
    expect(out).not.toMatch(/[^\\]<img/);
  });
});
