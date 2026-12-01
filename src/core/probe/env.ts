// One environment for everything that runs tools: the machine check, the installation and the
// assistant. Apps opened from Finder or a desktop launcher get a minimal PATH, so the check and
// the runner must both use the user's login-shell PATH plus well-known tool folders. If they
// differ, the check finds a tool (for example Homebrew's cmake) that the runner cannot start.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";

const run = promisify(execFile);
const SEP = process.platform === "win32" ? ";" : ":";

/** Folders that GUI apps on macOS/Linux often lack on PATH. */
const EXTRA_PATH = [
  "/opt/homebrew/bin",
  "/usr/local/bin",
  "/usr/local/cuda/bin",
  "/opt/rocm/bin",
  "/usr/sbin",
  "/sbin",
];

/** Appends extra folders that exist and are missing, keeping the original PATH order first. */
export function mergePath(path: string, extra: string[], exists: (p: string) => boolean = existsSync): string {
  const out: string[] = [];
  for (const dir of [...path.split(SEP), ...extra.filter((d) => exists(d))]) {
    if (dir && !out.includes(dir)) out.push(dir);
  }
  return out.join(SEP);
}

export function extractMarked(output: string): string | undefined {
  return /__MDS_BEGIN__([\s\S]*?)__MDS_END__/.exec(output)?.[1];
}

/** The PATH of the user's login shell (what a terminal would have). */
export async function loginShellEnv(): Promise<NodeJS.ProcessEnv> {
  if (process.platform === "win32") return { ...process.env };
  const shell = process.env.SHELL ?? "/bin/zsh";
  try {
    const { stdout } = await run(shell, ["-ilc", 'printf "__MDS_BEGIN__%s__MDS_END__" "$PATH"'], { timeout: 10_000 });
    const path = extractMarked(stdout);
    if (path) return { ...process.env, PATH: path };
  } catch {
    // Fall back to the inherited environment.
  }
  return { ...process.env };
}

let cached: Promise<NodeJS.ProcessEnv> | undefined;

/** Login-shell PATH plus well-known tool folders, with a stable locale. Computed once. */
export function toolEnv(): Promise<NodeJS.ProcessEnv> {
  cached ??= loginShellEnv().then((env) => ({
    ...env,
    PATH: mergePath(env.PATH ?? "", EXTRA_PATH),
    LC_ALL: "C",
  }));
  return cached;
}
