import { describe, expect, it } from 'vitest';
import { redact, redactUrl } from '@kiroproof/core';

describe('redaction', () => {
  it.each([
    ['Authorization: Bearer abcdefghijklmnop123', 'abcdefghijklmnop123'],
    ['token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U', 'eyJhbGciOiJIUzI1NiJ9'],
    ['password=hunter2 next', 'hunter2'],
    ['{"apiKey": "zz-very-secret-value"}', 'zz-very-secret-value'],
    ['key sk-ant-REDACTMEabcdefghijklmnop', 'REDACTMEabcdefghijklmnop'],
    ['ghp_abcdefghijklmnopqrstuvwxyz0123', 'ghp_abcdefghijklmnopqrstuvwxyz0123'],
    ['AKIAABCDEFGHIJKLMNOP', 'AKIAABCDEFGHIJKLMNOP'],
  ])('removes the secret from %j', (input, secret) => {
    const out = redact(input);
    expect(out).not.toContain(secret);
    expect(out).toContain('[REDACTED]');
  });

  it('keeps ordinary text intact', () => {
    expect(redact('Expected "Biology Lab Report" to be visible')).toBe('Expected "Biology Lab Report" to be visible');
  });

  it('strips credentials and sensitive query parameters from URLs', () => {
    const out = redactUrl('https://user:pw@example.com/cb?code=abc123&token=xyz&page=2');
    expect(out).not.toContain('pw@');
    expect(out).not.toContain('abc123');
    expect(out).not.toContain('xyz');
    expect(out).toContain('page=2');
  });
});
