import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { KiroProofError, STEP_ACTIONS, stepSchema, type Step } from '@kiroproof/core';

export const AI_MODEL = 'claude-opus-5-5';
export const GEMINI_DEFAULT_MODEL = 'gemini-4-hydrogen';

export type AiProvider = 'anthropic' | 'gemini';

/**
 * Which provider drafts tests: KIROPROOF_AI_PROVIDER if set, otherwise whichever key is present (Anthropic first).
 * Returns null when no key is configured — the feature is then off.
 */
export function aiProvider(): AiProvider | null {
  const hasAnthropic = !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
  const hasGemini = !!process.env.GEMINI_API_KEY;
  const want = process.env.KIROPROOF_AI_PROVIDER;
  if (want === 'gemini') return hasGemini ? 'gemini' : null;
  if (want === 'anthropic') return hasAnthropic ? 'anthropic' : null;
  return hasAnthropic ? 'anthropic' : hasGemini ? 'gemini' : null;
}
export const aiConfigured = (): boolean => aiProvider() !== null;
export const aiModel = (): string => (aiProvider() === 'gemini' ? process.env.KIROPROOF_GEMINI_MODEL || GEMINI_DEFAULT_MODEL : AI_MODEL);
/** Shown next to the button so people know where their requirement text goes. */
export function aiDataNote(): string {
  return aiProvider() === 'gemini'
    ? 'Sends this requirement and the app\u2019s button/label names to Google Gemini. On the free tier Google may use them to improve its products and human reviewers may read them — do not use it for confidential specs.'
    : 'Sends this requirement and the app\u2019s button/label names to Anthropic.';
}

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
type RawDraft = z.infer<typeof Draft>;

async function callClaude(text: string, client: Anthropic): Promise<{ model: string; parsed: RawDraft }> {
  let response;
  try {
    response = await client.messages.parse({
      model: AI_MODEL,
      max_tokens: 16000,
      messages: [{ role: 'user', content: text }],
      output_config: { format: zodOutputFormat(Draft) },
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new KiroProofError('INVALID_INPUT', 'The Anthropic API key was rejected.', 'Check ANTHROPIC_API_KEY.');
    if (e instanceof Anthropic.RateLimitError) throw new KiroProofError('INVALID_INPUT', 'Anthropic API rate limit reached — try again shortly.');
    if (e instanceof Anthropic.APIError) throw new KiroProofError('INVALID_INPUT', `Anthropic API error ${e.status ?? ''}: ${e.message}`.trim());
    throw new KiroProofError('INVALID_INPUT', `Could not reach the Anthropic API: ${(e as Error).message}`);
  }
  if (response.stop_reason === 'refusal') throw new KiroProofError('INVALID_INPUT', 'Claude declined to draft tests for this requirement.');
  if (!response.parsed_output) throw new KiroProofError('INVALID_INPUT', 'Claude returned no usable draft.');
  return { model: response.model, parsed: response.parsed_output };
}

/** JSON Schema for Gemini's responseJsonSchema (plain subset: object/array/string/integer, required). */
const GEMINI_SCHEMA = {
  type: 'object',
  properties: {
    tests: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          criteria: { type: 'array', items: { type: 'integer' } },
          expected: { type: 'string' },
          stepsJson: { type: 'string', description: 'JSON array of KiroProof steps, as a string' },
        },
        required: ['name', 'criteria', 'expected', 'stepsJson'],
      },
    },
  },
  required: ['tests'],
};

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

async function callGemini(text: string, fetchImpl: FetchLike = fetch as unknown as FetchLike): Promise<{ model: string; parsed: RawDraft }> {
  const model = process.env.KIROPROOF_GEMINI_MODEL || GEMINI_DEFAULT_MODEL;
  if (!/^[a-z0-9.-]{1,80}$/i.test(model)) throw new KiroProofError('INVALID_INPUT', 'KIROPROOF_GEMINI_MODEL is not a valid model name.');
  // The key travels as the documented query parameter and is never logged or returned.
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY ?? '')}`;
  let res;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text }] }], generationConfig: { responseMimeType: 'application/json', responseJsonSchema: GEMINI_SCHEMA, maxOutputTokens: 16000 } }),
      signal: AbortSignal.timeout(120_000),
    });
  } catch (e) {
    throw new KiroProofError('INVALID_INPUT', `Could not reach the Gemini API: ${(e as Error).message}`);
  }
  const body = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; status?: string };
    promptFeedback?: { blockReason?: string };
    candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[];
  };
  if (!res.ok) {
    const why = body.error?.status === 'RESOURCE_EXHAUSTED' ? 'free-tier rate limit reached — try again shortly' : res.status === 400 || res.status === 403 ? 'the key or model was rejected' : `HTTP ${res.status}`;
    throw new KiroProofError('INVALID_INPUT', `Gemini API error: ${why}.`, body.error?.message ? String(body.error.message).replace(/key=[^&\s]+/g, 'key=…').slice(0, 300) : undefined);
  }
  if (body.promptFeedback?.blockReason) throw new KiroProofError('INVALID_INPUT', `Gemini blocked the request (${body.promptFeedback.blockReason}).`);
  const cand = body.candidates?.[0];
  if (!cand) throw new KiroProofError('INVALID_INPUT', 'Gemini returned no answer.');
  if (cand.finishReason && cand.finishReason !== 'STOP') throw new KiroProofError('INVALID_INPUT', `Gemini stopped early (${cand.finishReason}); no draft was saved.`);
  const out = (cand.content?.parts ?? []).map((p) => p.text ?? '').join('');
  let json: unknown;
  try {
    json = JSON.parse(out);
  } catch {
    throw new KiroProofError('INVALID_INPUT', 'Gemini did not return valid JSON.');
  }
  const parsed = Draft.safeParse(json);
  if (!parsed.success) throw new KiroProofError('INVALID_INPUT', 'Gemini returned JSON in an unexpected shape.');
  return { model, parsed: parsed.data };
}

/**
 * Asks the configured provider to draft tests. KiroProof then validates every step with its own schema; invalid
 * tests are rejected with the reason. Callers must add the result as skipped drafts — a model never decides pass/fail.
 */
export async function draftTestsWithAi(req: AiRequirement, inventory: unknown[], example: unknown, deps: { anthropic?: Anthropic; fetch?: FetchLike } = {}): Promise<AiResult> {
  const provider = aiProvider();
  if (!provider) throw new KiroProofError('INVALID_INPUT', 'AI test drafting is off: no API key is set.', 'Set GEMINI_API_KEY (free key from Google AI Studio) or ANTHROPIC_API_KEY before starting "kiroproof serve". Everything else works without it.');
  const text = prompt(req, inventory, example);
  const { model, parsed } = provider === 'gemini' ? await callGemini(text, deps.fetch) : await callClaude(text, deps.anthropic ?? new Anthropic());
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
  return { model, drafts, rejected };
}

/** Back-compat name used by earlier callers/tests. */
export const draftTestsWithClaude = (req: AiRequirement, inventory: unknown[], example: unknown, client?: Anthropic) => draftTestsWithAi(req, inventory, example, client ? { anthropic: client } : {});
