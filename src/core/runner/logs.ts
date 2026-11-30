export interface RedactContext {
  home: string;
  user: string;
  hostname: string;
}

/** Removes personal data and secrets before a log is shown to the AI or copied for the forum. */
export function redact(text: string, ctx: RedactContext): string {
  let out = text.replace(/sk-ant-[A-Za-z0-9_-]+/g, "<redacted>");
  if (ctx.home) out = out.split(ctx.home).join("~");
  if (ctx.hostname) out = out.split(ctx.hostname).join("<host>");
  if (ctx.user) out = out.replace(new RegExp(`\\b${escapeRegExp(ctx.user)}\\b`, "g"), "<user>");
  return out;
}

const ERROR_PATTERNS = [
  /CMake Error/,
  /\berror:/i,
  /fatal error/i,
  /undefined reference/,
  /\*\*\* \[.*\] Error \d+/,
  /The following tests FAILED/,
  /Segmentation fault/,
  /Killed signal terminated program/,
];

/** `context` lines around the first error; without an error, the last lines. */
export function firstErrorExcerpt(log: string, context = 20): string {
  const lines = log.split(/\r?\n/);
  const idx = lines.findIndex((l) => ERROR_PATTERNS.some((p) => p.test(l)));
  if (idx === -1) return lines.slice(-(context + 1)).join("\n");
  return lines.slice(Math.max(0, idx - context), idx + context + 1).join("\n");
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
