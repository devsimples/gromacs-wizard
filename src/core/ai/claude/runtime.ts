import { spawn } from "node:child_process";
import { buildClaudeArgs, type ClaudeSessionSpec } from "./args.js";
import { JsonLineSplitter, encodeUserMessage, readResult, type ClaudeResult } from "./stream.js";

export interface LocalClaude {
  /** Absolute path of the user's `claude` executable. */
  path: string;
  /** Environment with the user's login-shell PATH, so Claude Code finds its own dependencies. */
  env: NodeJS.ProcessEnv;
}

export interface TurnOutcome {
  result?: ClaudeResult;
  exitCode: number | null;
  /** Last part of stderr, for error messages. */
  stderr: string;
  cancelled: boolean;
}

const STDERR_TAIL = 4096;

/** Runs one headless turn: sends the message, closes stdin and waits for the process to exit. */
export function runClaudeTurn(
  claude: LocalClaude,
  spec: ClaudeSessionSpec,
  message: string,
  opts: { cwd: string; signal?: AbortSignal; onEvent?: (event: unknown) => void },
): Promise<TurnOutcome> {
  return new Promise((resolve) => {
    const child = spawn(claude.path, buildClaudeArgs(spec), {
      cwd: opts.cwd,
      env: claude.env,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    const splitter = new JsonLineSplitter();
    let result: ClaudeResult | undefined;
    let stderr = "";
    let cancelled = false;
    let done = false;

    const handle = (event: unknown) => {
      opts.onEvent?.(event);
      result = readResult(event) ?? result;
    };
    const onAbort = () => {
      cancelled = true;
      child.kill("SIGINT");
    };
    opts.signal?.addEventListener("abort", onAbort, { once: true });

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => splitter.push(chunk).forEach(handle));
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-STDERR_TAIL);
    });
    child.stdin.on("error", () => {
      // Claude Code may close stdin first; the exit handler reports what happened.
    });

    const finish = (exitCode: number | null, extra = "") => {
      if (done) return;
      done = true;
      opts.signal?.removeEventListener("abort", onAbort);
      splitter.flush().forEach(handle);
      resolve({ ...(result ? { result } : {}), exitCode, stderr: `${extra}${stderr}`, cancelled });
    };
    child.on("error", (err) => finish(null, `${err.message}\n`));
    child.on("close", (code) => finish(code));

    child.stdin.write(encodeUserMessage(message));
    child.stdin.end();
  });
}
