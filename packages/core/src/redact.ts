const MASK = '[REDACTED]';

const PATTERNS: [RegExp, string | ((...m: string[]) => string)][] = [
  // Authorization: Bearer xxx / Basic xxx
  [/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, (_m, scheme) => `${scheme} ${MASK}`],
  // JSON Web Tokens
  [/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g, MASK],
  // Well-known key prefixes (OpenAI/Anthropic style, GitHub, AWS, Slack, Stripe)
  [/\b(sk|pk|rk)[-_](live|test|ant|proj)?[-_]?[A-Za-z0-9_-]{16,}\b/g, MASK],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, MASK],
  [/\bAKIA[0-9A-Z]{16}\b/g, MASK],
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}\b/g, MASK],
  // key=value or "key": "value" where key looks sensitive
  [
    /(["']?)(password|passwd|pwd|secret|token|api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|auth|authorization|session(?:id)?|cookie|client[_-]?secret|private[_-]?key)\1(\s*[:=]\s*)(["']?)([^"'&\s,;}]+)\4/gi,
    (_m, q, key, sep, vq) => `${q}${key}${q}${sep}${vq}${MASK}${vq}`,
  ],
];

/** Removes secret-looking substrings. Conservative: it may over-redact, never under-redact known shapes. */
export function redact(input: string): string {
  if (!input) return input;
  let out = input;
  for (const [re, rep] of PATTERNS) {
    out = out.replace(re, rep as never);
  }
  return out;
}

const SENSITIVE_QUERY = /^(password|passwd|pwd|secret|token|key|api[_-]?key|access_token|refresh_token|code|sig|signature|auth|session|jwt)$/i;

/** Strips sensitive query parameters from URLs recorded as evidence. */
export function redactUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.username = '';
    u.password = '';
    for (const key of [...u.searchParams.keys()]) {
      if (SENSITIVE_QUERY.test(key)) u.searchParams.set(key, MASK);
    }
    return redact(u.toString());
  } catch {
    return redact(raw);
  }
}

export const SECRET_MASK = '••••••';
