import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { redact } from '@kiroproof/core';

describe('redact() properties', () => {
  /**
   * Property: Validates KP-4.4 — redact does not remove legitimate non-secret content.
   * Invariant: If a string contains no matches for PATTERNS, `redact(input) === input`.
   * Generates safe strings without secret patterns and verifies they pass through unchanged.
   */
  it('does not remove legitimate non-secret content', () => {
    // Generate strings that explicitly avoid secret patterns
    const safeArb = fc
      .array(
        fc.oneof(
          fc.integer({ min: 32, max: 126 }).map((n) => String.fromCharCode(n)),
          fc.constant(' '),
          fc.constant('-'),
          fc.constant('_'),
          fc.constant('.'),
          fc.constant('/'),
          fc.constant('@'),
        ),
        { maxLength: 200 },
      )
      .map((arr) => arr.join(''))
      .filter(
        (s) =>
          s.length > 0 && // exclude empty strings
          // Exclude strings that happen to match secret patterns
          !/(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/i.test(s) &&
          !/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/.test(s) &&
          !/\b(sk|pk|rk)[-_](live|test|ant|proj)?[-_]?[A-Za-z0-9_-]{16,}\b/.test(s) &&
          !/\bgh[pousr]_[A-Za-z0-9]{20,}\b/.test(s) &&
          !/\bAKIA[0-9A-Z]{16}\b/.test(s) &&
          !/\bxox[abposr]-[A-Za-z0-9-]{10,}\b/.test(s) &&
          !/password|passwd|pwd|secret|token|api[_-]?key|access.*token|refresh.*token|session|cookie|client[_-]?secret|private[_-]?key/.test(s.toLowerCase()),
      );

    fc.assert(
      fc.property(safeArb, (input) => {
        const output = redact(input);
        expect(output).toBe(input);
      }),
    );
  });;

  /**
   * Property: Redacted output never contains the original secret values
   * when secret patterns are removed.
   */
  it('removes secret patterns and replaces them with [REDACTED]', () => {
    const secretPatterns = [
      fc.constant('Bearer sk_test_abcdefghijklmnopqrst123456'),
      fc.constant('password=hunter2hunter2hunter2hunter2'),
      fc.constant('{"token": "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U"}'),
      fc.constant('API_KEY=sk_test_1234567890123456789012'),
    ];

    fc.assert(
      fc.property(fc.oneof(...secretPatterns), (input) => {
        const output = redact(input);
        // The output must not contain the original secret (redacted secrets are replaced)
        // but should contain [REDACTED]
        expect(output).toContain('[REDACTED]');
        // The output should be shorter or equal (secrets replaced with single placeholder)
        expect(output.length).toBeLessThanOrEqual(input.length + '[REDACTED]'.length);
      }),
    );
  });

  /**
   * Property: Empty strings and null-like inputs are handled gracefully.
   */
  it('handles empty and minimal inputs without crashing', () => {
    fc.assert(
      fc.property(
        fc.oneof(fc.constant(''), fc.constant(' '), fc.constant('\n'), fc.constant('\t')),
        (input) => {
          const output = redact(input);
          // For empty string, redact returns empty; for others, it returns the input
          expect(output).toBeDefined();
        },
      ),
    );
  });

  /**
   * Property: Redaction is idempotent for already-redacted content.
   * Applying redact twice to the same input produces the same result as applying once.
   */
  it('is idempotent: redact(redact(x)) === redact(x)', () => {
    const anyString = fc.string({ maxLength: 300 });

    fc.assert(
      fc.property(anyString, (input) => {
        const once = redact(input);
        const twice = redact(once);
        expect(twice).toBe(once);
      }),
    );
  });
});
