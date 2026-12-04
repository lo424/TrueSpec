import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Which code was verified. Recorded only when the project is inside a git work tree. */
export interface SourceInfo {
  commit: string;
  branch: string;
  /** True if the project folder had uncommitted changes when the run started. */
  dirty: boolean;
}

function git(cwd: string, args: string[]): string | null {
  try {
    // Fixed git sub-commands with fixed arguments; never user-supplied input and never through a shell.
    return execFileSync('git', args, { cwd, encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim();
  } catch {
    return null;
  }
}

export function gitSource(projectDir: string): SourceInfo | undefined {
  const commit = git(projectDir, ['rev-parse', 'HEAD']);
  if (!commit || !/^[0-9a-f]{40,64}$/.test(commit)) return undefined;
  const branch = git(projectDir, ['rev-parse', '--abbrev-ref', 'HEAD']) ?? 'unknown';
  // Only the project folder counts, and KiroProof's own run output is ignored.
  const status = git(projectDir, ['status', '--porcelain', '--', '.', ':(exclude).kiroproof']);
  return { commit, branch: branch.slice(0, 200), dirty: status === null ? false : status.length > 0 };
}

export const sha256File = (file: string): string => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

export type IntegrityStatus = 'intact' | 'modified' | 'unrecorded';

/**
 * Compares report.json with the SHA-256 recorded in summary.json when the run finished. Detects accidental or
 * manual edits after the fact; it is a checksum, not a cryptographic signature.
 */
export function reportIntegrity(runDir: string, recorded: string | undefined): IntegrityStatus {
  if (!recorded) return 'unrecorded';
  try {
    return sha256File(path.join(runDir, 'report.json')) === recorded ? 'intact' : 'modified';
  } catch {
    return 'modified';
  }
}
