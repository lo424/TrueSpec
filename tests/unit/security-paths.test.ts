import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { assertRunId, evidencePath, resolveInside, safeFileName } from '@kiroproof/core';
import { tmpDir } from '../helpers.js';

describe('resolveInside (path traversal protection)', () => {
  const root = tmpDir('kp-root-');
  fs.mkdirSync(path.join(root, 'sub'), { recursive: true });

  it('resolves normal relative paths', () => {
    expect(resolveInside(root, 'sub/file.md')).toBe(path.join(root, 'sub', 'file.md'));
  });
  it.each(['../secret', 'sub/../../secret', '..\\secret', '/etc/passwd', 'C:\\Windows\\win.ini', 'c:/x', '', 'a\0b'])('rejects %j', (p) => {
    expect(() => resolveInside(root, p)).toThrow();
  });
  it('rejects symlinks that escape the root', () => {
    const outside = tmpDir('kp-outside-');
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'x');
    const link = path.join(root, 'link');
    try {
      fs.symlinkSync(outside, link, 'junction');
    } catch {
      return; // symlinks not permitted on this machine; lexical checks above still apply
    }
    expect(() => resolveInside(root, 'link/secret.txt')).toThrow(/symbolic link/);
  });
});

describe('run IDs and file names', () => {
  it('accepts generated run IDs only', () => {
    expect(assertRunId('RUN-20261202-101500-ab12')).toBe('RUN-20261202-101500-ab12');
    for (const bad of ['../RUN', 'RUN-1', 'RUN-20261202-101500-ab12/../x', '']) expect(() => assertRunId(bad)).toThrow();
  });
  it('sanitizes file names', () => {
    expect(safeFileName('../../etc/passwd')).toBe('etc-passwd');
    expect(safeFileName('')).toBe('file');
  });
  it('evidencePath refuses to leave the run directory', () => {
    const proj = tmpDir('kp-proj-');
    const runDir = path.join(proj, '.kiroproof', 'runs', 'RUN-20261202-101500-ab12');
    fs.mkdirSync(path.join(runDir, 'screenshots'), { recursive: true });
    fs.writeFileSync(path.join(runDir, 'screenshots', 'a.png'), 'x');
    fs.writeFileSync(path.join(proj, '.env'), 'SECRET=1');
    expect(evidencePath(proj, 'RUN-20261202-101500-ab12', 'screenshots/a.png')).toContain('a.png');
    expect(() => evidencePath(proj, 'RUN-20261202-101500-ab12', '../../../.env')).toThrow();
    expect(() => evidencePath(proj, 'RUN-20261202-101500-ab12', 'missing.png')).toThrow(/not found/);
  });
});
