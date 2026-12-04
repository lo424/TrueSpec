import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { kiroproofHome } from './registry.js';

/** One state-changing action taken through the dashboard API or an MCP tool. Stored locally only. */
export interface AuditEntry {
  at: string;
  /** OS account that ran the KiroProof process. */
  user: string;
  source: 'dashboard' | 'mcp' | 'cli';
  action: string;
  /** HTTP status for dashboard actions; "ok"/"error" otherwise. */
  result: number | 'ok' | 'error';
  /** Project id or folder name, when the action concerned one. */
  project?: string;
}

const file = () => path.join(kiroproofHome(), 'audit.jsonl');
let cachedUser: string | null = null;
const user = () => {
  if (cachedUser === null) {
    try {
      cachedUser = os.userInfo().username;
    } catch {
      cachedUser = 'unknown';
    }
  }
  return cachedUser;
};

/** Appends one line; never throws (auditing must not break the action it records). Keeps the last ~5000 lines. */
export function recordAudit(e: Omit<AuditEntry, 'at' | 'user'>): void {
  try {
    fs.mkdirSync(kiroproofHome(), { recursive: true });
    fs.appendFileSync(file(), JSON.stringify({ at: new Date().toISOString(), user: user(), ...e }) + '\n');
    const stat = fs.statSync(file());
    if (stat.size > 2_000_000) {
      const lines = fs.readFileSync(file(), 'utf8').trim().split('\n');
      fs.writeFileSync(file(), lines.slice(-5000).join('\n') + '\n');
    }
  } catch {
    /* ignore */
  }
}

export function readAudit(limit = 200): AuditEntry[] {
  try {
    return fs
      .readFileSync(file(), 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .slice(-limit)
      .reverse()
      .flatMap((l) => {
        try {
          return [JSON.parse(l) as AuditEntry];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
}
