import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { compareVersions } from "../../version.js";
import type { LocalClaude } from "./runtime.js";

const run = promisify(execFile);

/** Oldest Claude Code with every flag the assistant uses (`--permission-prompts` is the newest one). */
export const MIN_CLAUDE_VERSION = "2.1.259";

export function parseClaudeVersion(output: string): string | undefined {
  return /(\d+\.\d+\.\d+)/.exec(output)?.[1];
}

export function isSupportedVersion(version: string): boolean {
  return compareVersions(version, MIN_CLAUDE_VERSION) >= 0;
}

export function extractMarked(output: string): string | undefined {
  return /__MDS_BEGIN__([\s\S]*?)__MDS_END__/.exec(output)?.[1];
}

/**
 * Apps opened from Finder or a desktop launcher get a minimal PATH. Ask the user's login shell
 * for the real one, so the user's `claude` (and what it needs) can be found.
 */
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

export type ClaudeDetection =
  | ({ found: true; version: string } & LocalClaude)
  | { found: false; reason: string };

/** Usual install locations, for when the login shell PATH does not include them. */
function knownLocations(): string[] {
  const home = os.homedir();
  return process.platform === "win32"
    ? [join(home, ".local", "bin", "claude.exe"), join(home, "AppData", "Roaming", "npm", "claude.cmd")]
    : [join(home, ".local", "bin", "claude"), join(home, ".claude", "local", "claude"), "/opt/homebrew/bin/claude", "/usr/local/bin/claude"];
}

/** Finds the user's Claude Code CLI and checks its version. Never throws. */
export async function detectLocalClaude(): Promise<ClaudeDetection> {
  const env = await loginShellEnv();
  let path = "";
  try {
    const finder = process.platform === "win32" ? "where" : "/usr/bin/which";
    path = (await run(finder, ["claude"], { env, timeout: 5_000 })).stdout.split(/\r?\n/)[0]?.trim() ?? "";
  } catch {
    path = "";
  }
  if (!path) path = knownLocations().find((p) => existsSync(p)) ?? "";
  if (!path) {
    return { found: false, reason: "Claude Code was not found. Install it from claude.com/code and log in once by running `claude` in a terminal." };
  }
  try {
    const { stdout } = await run(path, ["--version"], { env, timeout: 15_000 });
    const version = parseClaudeVersion(stdout);
    if (!version) return { found: false, reason: `Could not read the Claude Code version from ${path}.` };
    if (!isSupportedVersion(version)) {
      return { found: false, reason: `Claude Code ${version} is too old; version ${MIN_CLAUDE_VERSION} or newer is needed. Run \`claude update\`.` };
    }
    return { found: true, path, env, version };
  } catch (err) {
    return { found: false, reason: `${path} --version failed: ${(err instanceof Error ? err.message : String(err)).split("\n")[0]}` };
  }
}
