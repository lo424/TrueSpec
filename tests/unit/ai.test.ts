import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error -- built JS module without a package export for this file
import { draftTestsWithClaude } from '../../packages/server/dist/ai.js';

const req = { id: 'REQ-1', title: 'Title validation', description: 'Empty titles are rejected.', acceptanceCriteria: ['An empty title shows an error.', 'Nothing is saved.'] };
const fake = (parsed: unknown, stop_reason = 'end_turn') => ({ messages: { parse: async () => ({ model: 'claude-test', stop_reason, parsed_output: parsed }) } });

describe('AI test drafting', () => {
  const saved = process.env.ANTHROPIC_API_KEY;
  afterEach(() => { if (saved === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = saved; });

  it('is off without credentials', async () => {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_AUTH_TOKEN;
    await expect(draftTestsWithClaude(req, [], null, fake({ tests: [] }))).rejects.toThrow(/no Anthropic API key/);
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
