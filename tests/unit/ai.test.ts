import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error -- built JS module without a package export for this file
import { draftTestsWithAi, draftTestsWithClaude } from '../../packages/server/dist/ai.js';

const req = { id: 'REQ-1', title: 'Title validation', description: 'Empty titles are rejected.', acceptanceCriteria: ['An empty title shows an error.', 'Nothing is saved.'] };
const fake = (parsed: unknown, stop_reason = 'end_turn') => ({ messages: { parse: async () => ({ model: 'claude-test', stop_reason, parsed_output: parsed }) } });

describe('AI test drafting', () => {
  const saved = process.env.ANTHROPIC_API_KEY;
  afterEach(() => { if (saved === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = saved; delete process.env.GEMINI_API_KEY; delete process.env.KIROPROOF_AI_PROVIDER; });

  it('is off without credentials', async () => {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_AUTH_TOKEN;
    await expect(draftTestsWithClaude(req, [], null, fake({ tests: [] }))).rejects.toThrow(/no API key is set/);
  });

  it('keeps only drafts whose steps pass KiroProof validation', async () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    const good = [{ action: 'navigate', path: '/' }, { action: 'click', target: { role: 'button', name: 'Add' } }, { action: 'expectText', target: '#title-error', text: 'required' }];
    const r = await draftTestsWithClaude(req, [], null, fake({ tests: [
      { name: 'empty title', criteria: [1, 9], expected: 'error shown', stepsJson: JSON.stringify(good) },
      { name: 'broken json', criteria: [1], expected: '', stepsJson: '[{' },
      { name: 'invented action', criteria: [2], expected: '', stepsJson: JSON.stringify([{ action: 'runScript', code: 'alert(1)' }]) },
    ] }));
    expect(r.model).toBe('claude-test');
    expect(r.drafts).toHaveLength(1);
    expect(r.drafts[0].criteria).toEqual([1]); // out-of-range criterion 9 dropped
    expect(r.rejected.map((x: { name: string }) => x.name)).toEqual(['broken json', 'invented action']);
  });

  it('reports a refusal instead of inventing tests', async () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    await expect(draftTestsWithClaude(req, [], null, fake(null, 'refusal'))).rejects.toThrow(/declined/);
  });
});

describe('Gemini provider', () => {
  const good = [{ action: 'navigate', path: '/' }, { action: 'expectText', target: '#title-error', text: 'required' }];
  const reply = (status: number, body: unknown) => async (url: string, init: { body: string }) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: status < 400, status, json: async () => body };
  };
  let calls: { url: string; body: { generationConfig: { responseMimeType: string } } }[] = [];
  const setup = () => {
    calls = [];
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_AUTH_TOKEN;
    process.env.GEMINI_API_KEY = 'gem-secret-123';
  };

  it('uses Gemini when only a Gemini key is set, asks for JSON, and validates the steps', async () => {
    setup();
    const text = JSON.stringify({ tests: [{ name: 'empty title', criteria: [1], expected: 'error', stepsJson: JSON.stringify(good) }] });
    const r = await draftTestsWithAi(req, [], null, { fetch: reply(200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] }) });
    expect(r.model).toBe('gemini-4-hydrogen');
    expect(r.drafts).toHaveLength(1);
    expect(calls[0]!.url).toMatch(/models\/gemini-4-hydrogen:generateContent\?key=/);
    expect(calls[0]!.body.generationConfig.responseMimeType).toBe('application/json');
  });

  it('refuses truncated output and never leaks the key in errors', async () => {
    setup();
    await expect(draftTestsWithAi(req, [], null, { fetch: reply(200, { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"tests":[' }] } }] }) })).rejects.toThrow(/stopped early \(MAX_TOKENS\)/);
    const err = await draftTestsWithAi(req, [], null, { fetch: reply(429, { error: { status: 'RESOURCE_EXHAUSTED', message: 'quota for key=gem-secret-123 exceeded' } }) }).catch((e: Error & { hint?: string }) => e);
    expect(err.message).toMatch(/free-tier rate limit/);
    expect(`${err.message} ${err.hint ?? ''}`).not.toContain('gem-secret-123');
  });
});
