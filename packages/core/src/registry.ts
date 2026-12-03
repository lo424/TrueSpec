import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { KiroProofError } from './errors.js';
import { readJsonSafe, writeJsonAtomic } from './fsutil.js';

/** Global, per-user state lives in ~/.kiroproof (override with KIROPROOF_HOME). */
export function kiroproofHome(): string {
  return path.resolve(process.env.KIROPROOF_HOME || path.join(os.homedir(), '.kiroproof'));
}

export interface Preferences {
  theme: 'dark' | 'light' | 'system';
  defaultHeadless: boolean;
}

export interface ProjectEntry {
  id: string;
  path: string;
  name: string;
  addedAt: string;
  lastOpenedAt: string;
}

export interface AppState {
  version: 1;
  projects: ProjectEntry[];
  activeProjectId: string | null;
  preferences: Preferences;
}

const DEFAULT_STATE: AppState = {
  version: 1,
  projects: [],
  activeProjectId: null,
  preferences: { theme: 'dark', defaultHeadless: true },
};

function statePath(): string {
  return path.join(kiroproofHome(), 'state.json');
}

/** Stable project ID derived from its absolute path. */
export function projectIdFor(dir: string): string {
  const abs = path.resolve(dir);
  const key = process.platform === 'win32' ? abs.toLowerCase() : abs;
  return crypto.createHash('sha1').update(key).digest('hex').slice(0, 12);
}

export function readState(): AppState {
  const r = readJsonSafe<AppState>(statePath());
  if (!r.ok || !r.value || !Array.isArray(r.value.projects)) return structuredClone(DEFAULT_STATE);
  return { ...structuredClone(DEFAULT_STATE), ...r.value, preferences: { ...DEFAULT_STATE.preferences, ...r.value.preferences } };
}

export function writeState(state: AppState): void {
  writeJsonAtomic(statePath(), state);
}

/** Approves a directory. Only real, existing directories (not files) are accepted. */
export function approveProject(dir: string, name?: string): ProjectEntry {
  const abs = path.resolve(dir);
  let real: string;
  try {
    real = fs.realpathSync.native(abs);
  } catch {
    throw new KiroProofError('PROJECT_NOT_FOUND', `Directory not found: ${abs}`, 'Check the path and try again.');
  }
  if (!fs.statSync(real).isDirectory()) throw new KiroProofError('PROJECT_NOT_FOUND', `Not a directory: ${abs}`);
  if (real === path.parse(real).root) {
    throw new KiroProofError('PERMISSION_DENIED', 'Refusing to approve a filesystem root as a project', 'Select the project folder itself.');
  }
  const state = readState();
  const id = projectIdFor(real);
  const now = new Date().toISOString();
  let entry = state.projects.find((p) => p.id === id);
  if (entry) {
    entry.lastOpenedAt = now;
    if (name) entry.name = name;
  } else {
    entry = { id, path: real, name: name ?? path.basename(real), addedAt: now, lastOpenedAt: now };
    state.projects.push(entry);
  }
  state.activeProjectId = id;
  writeState(state);
  return entry;
}

export function forgetProject(id: string): void {
  const state = readState();
  state.projects = state.projects.filter((p) => p.id !== id);
  if (state.activeProjectId === id) state.activeProjectId = state.projects[0]?.id ?? null;
  writeState(state);
}

export function getApprovedProject(id: string): ProjectEntry {
  const p = readState().projects.find((x) => x.id === id);
  if (!p) throw new KiroProofError('PROJECT_NOT_APPROVED', `Unknown project ${id}`, 'Add the project in the dashboard or with "kiroproof serve".');
  return p;
}

/** Matches a path against approved entries using real paths (symlink-safe). */
export function isApprovedPath(dir: string, approved: string[]): string | null {
  let real: string;
  try {
    real = fs.realpathSync.native(path.resolve(dir));
  } catch {
    return null;
  }
  const norm = (p: string) => (process.platform === 'win32' ? p.toLowerCase() : p);
  for (const a of approved) {
    try {
      if (norm(fs.realpathSync.native(path.resolve(a))) === norm(real)) return real;
    } catch {
      /* stale entry */
    }
  }
  return null;
}

export function updatePreferences(patch: Partial<Preferences>): Preferences {
  const state = readState();
  state.preferences = { ...state.preferences, ...patch };
  writeState(state);
  return state.preferences;
}

// --- MCP activity (used to show honest "last seen" status, never a fake "connected") ---

export interface McpActivity {
  tool: string;
  at: string;
  ok: boolean;
  project?: string;
  /** Client name/version the MCP client reported in its initialize handshake (e.g. "Kiro"). */
  client?: string;
  /** Run ID mentioned in the tool's result, if any (run_verification, get_latest_report, …). */
  runId?: string;
  /** First line of the text returned to the client (redacted, truncated). */
  result?: string;
}

export function recordMcpActivity(a: McpActivity): void {
  try {
    const file = path.join(kiroproofHome(), 'mcp-activity.json');
    const prev = readJsonSafe<McpActivity[]>(file);
    const list = prev.ok && Array.isArray(prev.value) ? prev.value : [];
    list.unshift(a);
    writeJsonAtomic(file, list.slice(0, 50));
  } catch {
    /* activity tracking must never break a tool call */
  }
}

export function readMcpActivity(): McpActivity[] {
  const r = readJsonSafe<McpActivity[]>(path.join(kiroproofHome(), 'mcp-activity.json'));
  return r.ok && Array.isArray(r.value) ? r.value : [];
}
