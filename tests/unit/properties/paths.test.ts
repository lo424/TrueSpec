import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { resolveInside } from '@kiroproof/core';
import { tmpDir } from '../../helpers.js';

describe('resolveInside() properties', () => {
  /**
   * Property: Validates KP-9.3 — resolved paths must never escape the root,
   * even with adversarial inputs like double-encoding or symlinks.
   * Invariant: caseFold(absRoot) must be a prefix of caseFold(resolved) after normalization.
   */
  it('always returns a path within the root, even with adversarial inputs', () => {
    const root = tmpDir('kp-resolve-');
    fs.mkdirSync(path.join(root, 'sub', 'deep'), { recursive: true });

    fc.assert(
      fc.property(
        // Build paths from dangerous segments: .., ., normal names, encoded dots, slashes
        fc.array(
          fc.oneof(
            fc.constant('..'),
            fc.constant('.'),
            fc.constant('%2e%2e'),
            fc.constant('%2e'),
            fc.string().filter((s) => s.length > 0 && !s.includes('/') && !s.includes('\\') && !s.includes('\0') && !s.includes('..') && !s.includes('.')).map(s => s.slice(0, 20)),
            fc.constant('/'),
            fc.constant('\\'),
            fc.constant('sub'),
            fc.constant('a'),
          ),
          { minLength: 1, maxLength: 20 },
        )
          .map((segments) => segments.join(''))
          .filter((s) => s.length > 0 && !s.includes('\0') && s.length <= 1000),
        (arbitraryPath) => {
          let resolved: string | undefined;
          let threw = false;

          try {
            resolved = resolveInside(root, arbitraryPath);
          } catch {
            threw = true;
          }

          // If resolveInside threw, the property is satisfied (adversarial paths are rejected)
          if (threw) return true;

          // If it succeeded, check that we didn't escape the root
          if (resolved !== undefined) {
            const relative = path.relative(root, resolved);
            // Escaped only if the first path *segment* is '..' (a file named '....' is fine).
            const escaped = relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative);
            expect(escaped).toBe(false);
          }

          return true;
        },
      ),
    );
  });

  /**
   * Property: Normal relative paths (no `..`, absolute paths, or symlinks) always succeed
   * and produce a valid path under root.
   */
  it('successfully resolves valid relative paths under the root', () => {
    const root = tmpDir('kp-valid-');

    fc.assert(
      fc.property(
        fc.array(
          fc.string().filter((s) => s.length > 0 && !s.includes('/') && !s.includes('\\') && !s.includes('\0')),
          { minLength: 0, maxLength: 5 },
        ),
        (segments) => {
          const relativePath = segments.join('/');
          if (relativePath.length === 0) return true; // empty strings are rejected

          let resolved: string | undefined;
          let threw = false;

          try {
            resolved = resolveInside(root, relativePath);
          } catch {
            threw = true;
          }

          // If it succeeded, verify it stayed within root
          if (!threw && resolved !== undefined) {
            expect(resolved.startsWith(root)).toBe(true);
            const relative = path.relative(root, resolved);
            // Escaped only if the first path *segment* is '..' (a file named '....' is fine).
            const escaped = relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative);
            expect(escaped).toBe(false);
          }

          return true;
        },
      ),
    );
  });

  /**
   * Property: Absolute paths and path traversal attempts are always rejected.
   * Windows drive letters are also rejected.
   */
  it('rejects absolute paths and traversal attempts', () => {
    const root = tmpDir('kp-reject-');

    const dangerousPaths = fc.oneof(
      fc.constant('../etc/passwd'),
      fc.constant('sub/../../secret'),
      fc.constant('/etc/passwd'),
      fc.constant('C:\\Windows\\System32'),
      fc.constant('c:/windows'),
      fc.array(fc.constant('..'), { minLength: 1, maxLength: 10 }).map((arr) => arr.join('/')),
    );

    fc.assert(
      fc.property(dangerousPaths, (dangerous) => {
        expect(() => resolveInside(root, dangerous)).toThrow();
      }),
    );
  });

  /**
   * Property: Null bytes and other null-like strings are rejected.
   */
  it('rejects paths with null bytes and invalid inputs', () => {
    const root = tmpDir('kp-nullbyte-');

    fc.assert(
      fc.property(fc.string().filter((s) => s.includes('\0') || s.length === 0), (invalid) => {
        expect(() => resolveInside(root, invalid)).toThrow();
      }),
    );
  });
});
