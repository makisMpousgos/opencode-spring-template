// Redact likely secrets from text before it is persisted to execution history
// (plan §9: "Sensitive information, such as API keys or tokens, will be
// redacted from saved logs where feasible."). Applied to step input/output/
// error and run error before they are written to SQLite.
//
// This is a best-effort heuristic: it catches the common token/key shapes and
// labelled secrets, and never alters text that does not match a known pattern.

const REDACT = "[REDACTED]";

export function redactSecrets(text: string): string {
  if (!text) return text;
  let out = text;

  // 1. PEM private-key blocks (whole block).
  out = out.replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, REDACT);

  // 2. Known standalone token/key shapes.
  out = out.replace(/\bAKIA[0-9A-Z]{16}\b/g, REDACT); // AWS access key id
  out = out.replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, REDACT); // OpenAI/Anthropic-style
  out = out.replace(/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, REDACT); // GitHub
  out = out.replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, REDACT); // Slack
  out = out.replace(/\bAIza[0-9A-Za-z_-]{35}\b/g, REDACT); // Google API key
  out = out.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi, `Bearer ${REDACT}`);

  // 3. Labelled secrets: `key=value`, `key: value` (quoted or bare).
  out = out.replace(
    /\b(api[_-]?key|apikey|auth[_-]?token|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passwd|pwd)\b(\s*[:=]\s*)(?:"([^"]*)"|'([^']*)'|([A-Za-z0-9._~+/=-]{6,}))/gi,
    (_m, label: string, sep: string, dq: string, sq: string) =>
      `${label}${sep}${dq !== undefined ? `"${REDACT}"` : sq !== undefined ? `'${REDACT}'` : REDACT}`,
  );

  return out;
}
