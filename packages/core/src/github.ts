import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { KiroProofError } from './errors.js';
import { kiroproofHome } from './registry.js';

export type GitHost = 'github.com' | 'gitlab.com' | 'bitbucket.org';

export interface GitHubRef {
  /** Defaults to github.com. */
  host?: GitHost;
  owner: string;
  repo: string;
  /** Branch or tag from a /tree/<ref> link; default branch when absent. */
  ref?: string;
}

const NAME = /^[A-Za-z0-9_.-]{1,100}$/;
const REF = /^(?!-)(?!.*\.\.)[A-Za-z0-9._/-]{1,100}$/;

/**
 * Accepts public HTTPS repository links on github.com, gitlab.com and bitbucket.org, with an optional branch.
 * Returns null for anything else (local paths included), so callers can fall back to folder handling.
 */
export function parseGitHubUrl(input: string): GitHubRef | null {
  const s = input.trim();
  if (!/^https:\/\//i.test(s)) return null;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  const host = ({ 'github.com': 'github.com', 'www.github.com': 'github.com', 'gitlab.com': 'gitlab.com', 'www.gitlab.com': 'gitlab.com', 'bitbucket.org': 'bitbucket.org', 'www.bitbucket.org': 'bitbucket.org' } as const)[u.hostname.toLowerCase() as 'github.com'];
  if (!host) return null;
  if (u.username || u.password || u.port) throw new KiroProofError('INVALID_INPUT', 'Repository links must not contain credentials or a port.');
  const parts = u.pathname.split('/').filter(Boolean);
  const [owner, rawRepo, ...tail] = parts;
  const repo = rawRepo?.replace(/\.git$/i, '');
  if (!owner || !repo || !NAME.test(owner) || !NAME.test(repo) || owner.startsWith('.') || repo.startsWith('.')) {
    throw new KiroProofError('INVALID_INPUT', `Use a repository link like https://${host}/owner/repo`);
  }
  const base = host === 'github.com' ? { owner, repo } : { host, owner, repo };
  if (tail.length === 0) return base;
  // Branch links: GitHub /tree/<ref>, GitLab /-/tree/<ref>, Bitbucket /src/<ref>.
  const marker = host === 'github.com' ? ['tree'] : host === 'gitlab.com' ? ['-', 'tree'] : ['src'];
  const ok = marker.every((m, i) => tail[i] === m) && tail.length > marker.length;
  if (!ok) throw new KiroProofError('INVALID_INPUT', 'Only repository links or branch links are supported.');
  const ref = decodeURIComponent(tail.slice(marker.length).join('/'));
  if (!REF.test(ref)) throw new KiroProofError('INVALID_INPUT', `Unsupported branch name: ${ref}`);
  return { ...base, ref };
}

/** Where a GitHub project is checked out: <KIROPROOF_HOME>/repos/<owner>__<repo>[__<ref>]. */
export function githubCloneDir(g: GitHubRef): string {
  const ref = g.ref ? `__${g.ref.replace(/[^A-Za-z0-9._-]/g, '_')}` : '';
  const host = g.host && g.host !== 'github.com' ? `${g.host.split('.')[0]}__` : '';
  return path.join(kiroproofHome(), 'repos', `${host}${g.owner}__${g.repo}${ref}`);
}

function run(args: string[], cwd?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      {
        ...(cwd ? { cwd } : {}),
        timeout: 180_000,
        windowsHide: true,
        // Never prompt for credentials: private repositories fail fast instead of hanging.
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
      },
      (err, _out, stderr) => (err ? reject(new Error(String(stderr || err.message).trim().split('\n').slice(-2).join(' '))) : resolve()),
    );
  });
}

/**
 * Shallow-clones a public GitHub repository (or updates an existing clone) and returns its folder.
 * git runs with fixed arguments (no shell), no submodules and no credential prompts.
 */
export async function cloneGitHubRepo(g: GitHubRef): Promise<{ dir: string; reused: boolean }> {
  const dir = githubCloneDir(g);
  const url = `https://${g.host ?? 'github.com'}/${g.owner}/${g.repo}.git`;
  const safety = ['-c', 'protocol.file.allow=never', '-c', 'core.hooksPath=/dev/null', '-c', 'credential.helper='];
  if (fs.existsSync(path.join(dir, '.git'))) {
    try {
      await run([...safety, 'pull', '--ff-only', '--depth', '1'], dir);
    } catch {
      /* keep the existing checkout if the update fails (offline, force-pushed, …) */
    }
    return { dir, reused: true };
  }
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  try {
    await run([...safety, 'clone', '--depth', '1', '--single-branch', '--no-recurse-submodules', ...(g.ref ? ['--branch', g.ref] : []), '--', url, dir]);
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    const msg = (e as Error).message;
    if (/not found|could not read Username|Authentication|terminal prompts disabled/i.test(msg)) {
      throw new KiroProofError('PROJECT_NOT_FOUND', `Could not clone ${g.owner}/${g.repo}: the repository does not exist or is private.`, 'Only public repositories can be opened by link. Clone private ones yourself and open the folder.');
    }
    if (/Remote branch .* not found/i.test(msg)) throw new KiroProofError('PROJECT_NOT_FOUND', `Branch "${g.ref}" was not found in ${g.owner}/${g.repo}.`);
    throw new KiroProofError('PROJECT_NOT_FOUND', `Could not clone ${g.owner}/${g.repo}: ${msg}`, 'Check your internet connection and that git is installed.');
  }
  return { dir, reused: false };
}
