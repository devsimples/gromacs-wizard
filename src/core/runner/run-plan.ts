import type { ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { downloadPageUrl, parseMd5FromDownloadPage } from "../releases.js";
import type { Plan, Step, StepId } from "../types.js";
import { downloadFile, md5File, runCommand, signalTree } from "./exec.js";
import { firstErrorExcerpt } from "./logs.js";
import { watchdogDecision, type WatchdogConfig } from "./watchdog.js";

const GiB = 1024 ** 3;

export type RunnerEvent =
  | { type: "stepStart"; stepId: StepId; label: string; index: number; total: number }
  | { type: "stepDone"; stepId: StepId; skipped: boolean }
  | { type: "log"; stepId: StepId; line: string }
  | { type: "progress"; stepId: StepId; fraction: number }
  | { type: "watchdog"; action: "pause" | "resume"; freeBytes: number }
  | { type: "warning"; message: string };

export type RunOutcome =
  | { ok: true }
  | { ok: false; cancelled: true }
  | { ok: false; failedStep: StepId; code?: number; message: string; excerpt: string; logFile: string };

export interface RunnerDeps {
  /** Available RAM in bytes (MemAvailable on Linux, vm_stat on macOS). */
  availableMemory: () => Promise<number>;
  /**
   * Environment for every command: the same PATH the machine check used (login shell + extra
   * folders). A GUI app opened from Finder has a minimal PATH and would miss Homebrew's cmake.
   */
  env?: NodeJS.ProcessEnv;
  watchdogIntervalMs?: number;
  watchdog?: WatchdogConfig;
  fetchText?: (url: string) => Promise<string>;
}

export interface RunContext {
  workRoot: string;
  onEvent: (e: RunnerEvent) => void;
  signal?: AbortSignal;
  deps: RunnerDeps;
}

class StepFailure extends Error {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message);
  }
}

export async function runPlan(plan: Plan, ctx: RunContext): Promise<RunOutcome> {
  const stateFile = join(ctx.workRoot, "state", `${planKey(plan)}.json`);
  const done = new Set<StepId>(await readState(stateFile));
  const total = plan.steps.length;

  for (const [index, step] of plan.steps.entries()) {
    if (ctx.signal?.aborted) return { ok: false, cancelled: true };
    ctx.onEvent({ type: "stepStart", stepId: step.id, label: step.label, index, total });
    if (step.resumable && done.has(step.id)) {
      ctx.onEvent({ type: "stepDone", stepId: step.id, skipped: true });
      continue;
    }

    const logFile = join(ctx.workRoot, "logs", `${step.id}.log`);
    await mkdir(dirname(logFile), { recursive: true });
    await writeFile(logFile, "");
    const lines: string[] = [];
    const log = (line: string) => {
      lines.push(line);
      ctx.onEvent({ type: "log", stepId: step.id, line });
      void appendFile(logFile, `${line}\n`);
    };

    try {
      await executeStep(step, ctx, log);
    } catch (err) {
      if (ctx.signal?.aborted) return { ok: false, cancelled: true };
      const message = err instanceof Error ? err.message : String(err);
      log(message);
      return {
        ok: false,
        failedStep: step.id,
        ...(err instanceof StepFailure && err.code !== undefined ? { code: err.code } : {}),
        message,
        excerpt: firstErrorExcerpt(lines.join("\n")),
        logFile,
      };
    }

    done.add(step.id);
    await writeState(stateFile, [...done]);
    ctx.onEvent({ type: "stepDone", stepId: step.id, skipped: false });
  }
  return { ok: true };
}

async function executeStep(step: Step, ctx: RunContext, log: (l: string) => void): Promise<void> {
  const progress = (fraction: number) => ctx.onEvent({ type: "progress", stepId: step.id, fraction });
  const dl = { ...(ctx.signal ? { signal: ctx.signal } : {}), onProgress: progress };

  // Steps with a command run as a command (including bootstrap/extract adapted for WSL).
  if (step.command) {
    if (step.id === "extract" && step.command === "tar") {
      const target = step.args?.[step.args.indexOf("-C") + 1];
      if (target) await mkdir(target, { recursive: true });
    }
    await command(step.command, step.args ?? [], step.env ?? {}, ctx, log, step.heavy === true, step.cwd);
    return;
  }

  switch (step.id) {
    case "bootstrap": {
      if (!step.file || !step.url) throw new StepFailure("Bootstrap step without file or URL.");
      if (existsSync(step.file)) return;
      const archive = `${step.file}.tar.bz2`;
      log(`Downloading ${step.url}`);
      await downloadFile(step.url, archive, dl);
      const root = dirname(dirname(step.file));
      await command("tar", ["-xjf", archive, "-C", root, "bin/micromamba"], {}, ctx, log, false);
      await chmod(step.file, 0o755);
      await rm(archive, { force: true });
      return;
    }
    case "download": {
      if (!step.file || !step.url) throw new StepFailure("Download step without file or URL.");
      if (existsSync(step.file)) {
        log(`Already downloaded: ${step.file}`);
        return;
      }
      log(`Downloading ${step.url}`);
      await downloadFile(step.url, step.file, dl);
      return;
    }
    case "verify": {
      if (!step.file) throw new StepFailure("Verify step without a file.");
      const expected = step.md5 ?? (await publishedMd5(step, ctx, log));
      if (!expected) {
        const msg = "Could not get the published md5; file integrity was not verified.";
        log(msg);
        ctx.onEvent({ type: "warning", message: msg });
        return;
      }
      const actual = await md5File(step.file);
      log(`md5 expected ${expected}, got ${actual}`);
      if (actual !== expected) {
        await rm(step.file, { force: true });
        throw new StepFailure(
          `The md5 of the downloaded file (${actual}) does not match the published one (${expected}). The file was deleted; run again to download it once more.`,
        );
      }
      return;
    }
    default:
      throw new StepFailure(`Step ${step.id} has no command.`);
  }
}

async function command(
  cmd: string,
  args: string[],
  env: Record<string, string>,
  ctx: RunContext,
  log: (l: string) => void,
  heavy: boolean,
  cwd?: string,
): Promise<void> {
  const unix = process.platform !== "win32";
  // Heavy steps run at low priority so the machine stays usable.
  const [c, a] = heavy && unix ? ["nice", ["-n", "10", cmd, ...args]] : [cmd, args];
  log(`$ ${[cmd, ...args].join(" ")}`);

  let child: ChildProcess | undefined;
  const stop = heavy && unix ? startWatchdog(() => child, ctx) : () => {};
  try {
    const r = await runCommand(c, a, {
      ...(cwd ? { cwd } : {}),
      ...(ctx.deps.env ? { baseEnv: ctx.deps.env } : {}),
      env,
      ...(ctx.signal ? { signal: ctx.signal } : {}),
      onLine: log,
      onSpawn: (ch) => {
        child = ch;
      },
    });
    if (r.cancelled) throw new StepFailure("Cancelled by the user.");
    if (r.code !== 0) throw new StepFailure(`The command exited with code ${r.code}.`, r.code);
  } finally {
    stop();
  }
}

/** Samples available RAM and pauses (SIGSTOP) or resumes (SIGCONT) the build's process group. */
function startWatchdog(getChild: () => ChildProcess | undefined, ctx: RunContext): () => void {
  const cfg = ctx.deps.watchdog ?? { pauseBelowBytes: 1 * GiB, resumeAboveBytes: 2 * GiB };
  let paused = false;
  let busy = false;
  const timer = setInterval(async () => {
    const child = getChild();
    if (!child || busy) return;
    busy = true;
    try {
      const freeBytes = await ctx.deps.availableMemory();
      const action = watchdogDecision({ freeBytes, paused }, cfg);
      if (action === "pause") {
        signalTree(child, "SIGSTOP");
        paused = true;
        ctx.onEvent({ type: "watchdog", action, freeBytes });
      } else if (action === "resume") {
        signalTree(child, "SIGCONT");
        paused = false;
        ctx.onEvent({ type: "watchdog", action, freeBytes });
      }
    } finally {
      busy = false;
    }
  }, ctx.deps.watchdogIntervalMs ?? 2000);
  return () => {
    clearInterval(timer);
    const child = getChild();
    if (paused && child) signalTree(child, "SIGCONT");
  };
}

async function publishedMd5(step: Step, ctx: RunContext, log: (l: string) => void) {
  const version = step.file?.match(/gromacs-([\d.]+)\.tar\.gz$/)?.[1];
  if (!version || !ctx.deps.fetchText) return undefined;
  try {
    const url = downloadPageUrl(version);
    log(`Reading the published md5 from ${url}`);
    return parseMd5FromDownloadPage(await ctx.deps.fetchText(url));
  } catch {
    return undefined;
  }
}

function planKey(plan: Plan): string {
  return createHash("sha256").update(JSON.stringify(plan.steps)).digest("hex").slice(0, 16);
}

async function readState(file: string): Promise<StepId[]> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as StepId[];
  } catch {
    return [];
  }
}

async function writeState(file: string, ids: StepId[]): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(ids));
}
