import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { KiroProofError, STEP_ACTIONS, stepSchema, type Step } from '@kiroproof/core';

export const AI_MODEL = 'claude-opus-5-5';

/** True when the Anthropic SDK can find credentials in the environment. */
export const aiConfigured = (): boolean => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

const Draft = z.object({
  tests: z.array(
    z.object({
      name: z.string(),
      criteria: z.array(z.number().int()),
      expected: z.string(),
      /** JSON array of KiroProof steps; validated by KiroProof's own schema after generation. */
      stepsJson: z.string(),
    }),
  ),
});

export interface AiRequirement { id: string; title: string; description: string; acceptanceCriteria: string[] }
export interface AiDraft { name: string; criteria: number[]; expected: string; steps: Step[] }
export interface AiResult { model: string; drafts: AiDraft[]; rejected: { name: string; reason: string }[] }

function prompt(req: AiRequirement, inventory: unknown[], example: unknown): string {
  return [
    'You write end-to-end browser tests for KiroProof, a tool that verifies a web app against its requirements.',
    'Write 1-3 tests that each check one acceptance criterion of the requirement below, using ONLY elements listed in the page inventory.',
    `Allowed step actions: ${STEP_ACTIONS.join(', ')}.`,
    'Locators ("target") are one of: {"role":"button","name":"..."}, {"label":"...","exact":true}, {"testId":"..."}, {"text":"..."}, or a CSS selector string.',
    'Every test must start with {"action":"navigate","path":"/"} and must end with an expect* step that would FAIL if the criterion were not met. Prefer negative cases where the criterion is about rejection.',
    'Set "criteria" to the 1-based numbers of the acceptance criteria the test checks. Put the steps in "stepsJson" as a JSON array string.',
    '',
    `Requirement ${req.id}: ${req.title}`,
    req.description,
    'Acceptance criteria:',
    ...req.acceptanceCriteria.map((c, i) => `${i + 1}. ${c}`),
    '',
    `Example of an existing test in this project: ${JSON.stringify(example)}`,
    '',
    `Page inventory (visible named elements on "/"): ${JSON.stringify(inventory)}`,
  ].join('\n');
}

/**
 * Asks Claude to draft tests. KiroProof then validates every step with its own schema; invalid tests are rejected
 * with the reason. Callers must add the result as skipped drafts — a model never decides pass/fail.
 */
export async function draftTestsWithClaude(req: AiRequirement, inventory: unknown[], example: unknown, client = new Anthropic()): Promise<AiResult> {
  if (!aiConfigured()) throw new KiroProofError('INVALID_INPUT', 'AI test drafting is off: no Anthropic API key is set.', 'Set ANTHROPIC_API_KEY before starting "kiroproof serve" to enable it. Everything else works without it.');
  let response;
  try {
    response = await client.messages.parse({
      model: AI_MODEL,
      max_tokens: 16000,
      messages: [{ role: 'user', content: prompt(req, inventory, example) }],
      output_config: { format: zodOutputFormat(Draft) },
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new KiroProofError('INVALID_INPUT', 'The Anthropic API key was rejected.', 'Check ANTHROPIC_API_KEY.');
    if (e instanceof Anthropic.RateLimitError) throw new KiroProofError('INVALID_INPUT', 'Anthropic API rate limit reached — try again shortly.');
    if (e instanceof Anthropic.APIError) throw new KiroProofError('INVALID_INPUT', `Anthropic API error ${e.status ?? ''}: ${e.message}`.trim());
    throw new KiroProofError('INVALID_INPUT', `Could not reach the Anthropic API: ${(e as Error).message}`);
  }
  if (response.stop_reason === 'refusal') throw new KiroProofError('INVALID_INPUT', 'Claude declined to draft tests for this requirement.');
  const parsed = response.parsed_output;
  if (!parsed) throw new KiroProofError('INVALID_INPUT', 'Claude returned no usable draft.');
  const drafts: AiDraft[] = [];
  const rejected: AiResult['rejected'] = [];
  for (const t of parsed.tests.slice(0, 5)) {
    let steps: unknown;
    try {
      steps = JSON.parse(t.stepsJson);
    } catch {
      rejected.push({ name: t.name, reason: 'steps were not valid JSON' });
      continue;
    }
    const check = z.array(stepSchema).min(1).max(60).safeParse(steps);
    if (!check.success) {
      rejected.push({ name: t.name, reason: `invalid step: ${check.error.issues[0]?.message ?? 'schema mismatch'}` });
      continue;
    }
    const criteria = [...new Set(t.criteria)].filter((n) => n >= 1 && n <= req.acceptanceCriteria.length);
    drafts.push({ name: t.name.slice(0, 200), criteria, expected: t.expected.slice(0, 2000), steps: check.data });
  }
  return { model: response.model, drafts, rejected };
}
