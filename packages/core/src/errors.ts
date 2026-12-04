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
export class TrueSpecError extends Error {
  readonly code: ErrorCode;
  readonly hint: string | undefined;
  readonly details: unknown;

  constructor(code: ErrorCode, message: string, hint?: string, details?: unknown) {
    super(message);
    this.name = 'TrueSpecError';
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

/** Normalizes any thrown value into a TrueSpecError without leaking stack traces. */
export function toTrueSpecError(err: unknown): TrueSpecError {
  if (err instanceof TrueSpecError) return err;
  const e = err as NodeJS.ErrnoException | undefined;
  if (e && (e.code === 'EACCES' || e.code === 'EPERM')) {
    return new TrueSpecError('PERMISSION_DENIED', `Permission denied: ${e.path ?? 'file'}`, 'Check file permissions for the project directory.');
  }
  if (e && e.code === 'ENOENT') {
    return new TrueSpecError('PROJECT_NOT_FOUND', `Not found: ${e.path ?? 'path'}`, 'Check that the path exists.');
  }
  const message = err instanceof Error ? err.message : String(err);
  return new TrueSpecError('INTERNAL', message || 'Unexpected error');
}
