import type { Step } from "./types.js";

const SAFE = /^[\w./=:+,@%-]+$/;

/** sh-style quoting, so the displayed command can be pasted into a terminal. */
export function shellQuote(arg: string): string {
  return SAFE.test(arg) ? arg : `'${arg.replace(/'/g, "'\\''")}'`;
}

/** Text of a plan step as shown on the "Commands" tab. */
export function commandLine(s: Step): string {
  if (s.command) return `# ${s.label}\n${[s.command, ...(s.args ?? [])].map(shellQuote).join(" ")}`;
  if (s.url) return `# ${s.label}\n(download) ${s.url}`;
  return `# ${s.label}\n(md5) ${s.file ?? ""}${s.md5 ? ` = ${s.md5}` : ""}`;
}
