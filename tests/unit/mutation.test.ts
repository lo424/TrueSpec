import { describe, expect, it } from 'vitest';
import { generateMutants } from '@kiroproof/verification-engine';

describe('mutation generation', () => {
  it('mutates operators in code but never inside strings or comments', () => {
    const src = [
      '// if (a === b && c) — comment, not code',
      "const msg = 'a === b && true';",
      'if (x === 1 && ok) return true;',
    ].join('\n');
    const ms = generateMutants(src, 50);
    expect(ms.every((m) => m.line === 3)).toBe(true);
    expect(ms.map((m) => m.operator).sort()).toEqual(['&& → ||', '=== → !==', 'true → false'].sort());
    expect(ms.find((m) => m.operator === '=== → !==')!.mutated).toBe('if (x !== 1 && ok) return true;');
  });

  it('changes exactly one occurrence per mutant and respects the limit', () => {
    const ms = generateMutants('a = b > 1 || c > 2;', 10);
    expect(ms.filter((m) => m.operator === '> → >=')).toHaveLength(2);
    expect(ms[0]!.source.split('>=').length - 1).toBe(1);
    expect(generateMutants('a = b > 1 || c > 2;', 1)).toHaveLength(1);
  });
});
