import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkNavigationTarget, configSchema, formatIssues } from '@kiroproof/core';
import { exampleDir } from '../helpers.js';

const base = { name: 'App', baseURL: 'http://localhost:3000' };
const test = (steps: unknown[], id = 'TEST-1') => ({ id, name: 'n', steps });

describe('config schema', () => {
  it('accepts the bundled example configuration', () => {
    const raw = JSON.parse(fs.readFileSync(path.join(exampleDir, 'kiroproof.config.json'), 'utf8'));
    const r = configSchema.safeParse(raw);
    expect(r.success).toBe(true);
  });

  it('applies safe defaults', () => {
    const cfg = configSchema.parse(base);
    expect(cfg.browser.name).toBe('chromium');
    expect(cfg.retries).toBe(0);
    expect(cfg.allowDestructive).toBe(false);
    expect(cfg.evidence.screenshots).toBe('on-failure');
  });

  it('rejects duplicate requirement and test IDs with a path', () => {
    const r = configSchema.safeParse({
      ...base,
      requirements: [
        { id: 'REQ-1', title: 'a', tests: [test([{ action: 'navigate', path: '/' }])] },
        { id: 'REQ-1', title: 'b', tests: [test([{ action: 'navigate', path: '/' }])] },
      ],
    });
    expect(r.success).toBe(false);
    const msgs = formatIssues(r.error!).map((i) => `${i.path}: ${i.message}`);
    expect(msgs.some((m) => m.includes('requirements[1].id') && m.includes('Duplicate requirement'))).toBe(true);
    expect(msgs.some((m) => m.includes('Duplicate test ID "TEST-1"'))).toBe(true);
  });

  it('rejects navigation outside baseURL unless allowed', () => {
    const cfg = { ...base, requirements: [{ id: 'R1', title: 't', tests: [test([{ action: 'navigate', path: 'https://evil.example/' }])] }] };
    expect(configSchema.safeParse(cfg).success).toBe(false);
    expect(configSchema.safeParse({ ...cfg, allowedOrigins: ['https://evil.example'] }).success).toBe(true);
  });

  it('rejects non-http protocols', () => {
    expect(checkNavigationTarget('javascript:alert(1)', 'http://localhost:3000')).toMatch(/not allowed/);
    expect(checkNavigationTarget('file:///etc/passwd', 'http://localhost:3000')).toMatch(/not allowed/);
    expect(checkNavigationTarget('/ok?x=1', 'http://localhost:3000')).toBeNull();
    expect(configSchema.safeParse({ ...base, baseURL: 'file:///tmp' }).success).toBe(false);
  });

  it('rejects unknown actions and arbitrary JavaScript fields', () => {
    const evalStep = { ...base, requirements: [{ id: 'R1', title: 't', tests: [test([{ action: 'evaluate', script: 'alert(1)' }])] }] };
    expect(configSchema.safeParse(evalStep).success).toBe(false);
    const extra = { ...base, requirements: [{ id: 'R1', title: 't', tests: [test([{ action: 'click', target: '#a', script: 'x' }])] }] };
    expect(configSchema.safeParse(extra).success).toBe(false);
  });

  it('only allows KIROPROOF_* environment variables as fill values', () => {
    const mk = (env: string) => ({ ...base, requirements: [{ id: 'R1', title: 't', tests: [test([{ action: 'fill', target: '#p', value: { env } }])] }] });
    expect(configSchema.safeParse(mk('KIROPROOF_TEST_PASSWORD')).success).toBe(true);
    expect(configSchema.safeParse(mk('AWS_SECRET_ACCESS_KEY')).success).toBe(false);
  });

  it('validates IDs to be filesystem-safe', () => {
    const r = configSchema.safeParse({ ...base, requirements: [{ id: '../etc', title: 't' }] });
    expect(r.success).toBe(false);
  });
});
