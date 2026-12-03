/** Machine-readable error codes shared by the CLI, API and MCP server. */
export type ErrorCode =
  | 'CONFIG_NOT_FOUND'
  | 'CONFIG_INVALID'
  | 'CONFIG_EXISTS'
  | 'PROJECT_NOT_FOUND'
  | 'PROJECT_NOT_APPROVED'
  | 'PATH_OUTSIDE_PROJECT'
  | 'INVALID_INPUT'
  | 'RUN_NOT_FOUND'
  | 'TEST_NOT_FOUND'
  | 'REQUIREMENT_NOT_FOUND'
  | 'REPORT_CORRUPTED'
  | 'RUN_IN_PROGRESS'
  | 'APP_UNREACHABLE'
  | 'BROWSER_MISSING'
  | 'BROWSER_CRASHED'
  | 'NO_TESTS'
  | 'IMPORT_UNSUPPORTED'
  | 'PERMISSION_DENIED'
  | 'INTERNAL';

/** An expected, user-explainable failure. `hint` tells the user what to do next. */
export class KiroProofError extends Error {
  readonly code: ErrorCode;
  readonly hint: string | undefined;
  readonly details: unknown;

  constructor(code: ErrorCode, message: string, hint?: string, details?: unknown) {
    super(message);
    this.name = 'KiroProofError';
    this.code = code;
    this.hint = hint;
    this.details = details;
  }

  toJSON(): { code: ErrorCode; message: string; hint?: string; details?: unknown } {
    return {
      code: this.code,
      message: this.message,
      ...(this.hint ? { hint: this.hint } : {}),
      ...(this.details !== undefined ? { details: this.details } : {}),
    };
  }
}

/** Normalizes any thrown value into a KiroProofError without leaking stack traces. */
export function toKiroProofError(err: unknown): KiroProofError {
  if (err instanceof KiroProofError) return err;
  const e = err as NodeJS.ErrnoException | undefined;
  if (e && (e.code === 'EACCES' || e.code === 'EPERM')) {
    return new KiroProofError('PERMISSION_DENIED', `Permission denied: ${e.path ?? 'file'}`, 'Check file permissions for the project directory.');
  }
  if (e && e.code === 'ENOENT') {
    return new KiroProofError('PROJECT_NOT_FOUND', `Not found: ${e.path ?? 'path'}`, 'Check that the path exists.');
  }
  const message = err instanceof Error ? err.message : String(err);
  return new KiroProofError('INTERNAL', message || 'Unexpected error');
}
