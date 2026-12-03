import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Writes JSON via temp file + rename so readers never observe a half-written report. */
export function writeJsonAtomic(file: string, data: unknown): void {
  writeFileAtomic(file, JSON.stringify(data, null, 2) + '\n');
}

export function writeFileAtomic(file: string, content: string | Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, content);
  try {
    fs.renameSync(tmp, file);
  } catch (err) {
    // Windows can refuse rename over a file that is briefly open; fall back to copy.
    try {
      fs.copyFileSync(tmp, file);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
    if (!fs.existsSync(file)) throw err;
  }
}

export type SafeRead<T> = { ok: true; value: T } | { ok: false; reason: 'missing' | 'corrupted'; message: string };

/** Reads JSON without throwing: missing and corrupted files are reported, not crashed on. */
export function readJsonSafe<T>(file: string): SafeRead<T> {
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return { ok: false, reason: 'missing', message: `File not found: ${path.basename(file)}` };
  }
  try {
    return { ok: true, value: JSON.parse(raw) as T };
  } catch (e) {
    return { ok: false, reason: 'corrupted', message: `Could not parse ${path.basename(file)}: ${(e as Error).message}` };
  }
}

export function sha256(content: string): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}
