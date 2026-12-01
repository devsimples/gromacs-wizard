import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename } from "node:fs/promises";
import { dirname } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export interface RunOptions {
  cwd?: string;
  /** Base environment; defaults to process.env. `env` is applied on top of it. */
  baseEnv?: NodeJS.ProcessEnv;
  env?: Record<string, string>;
  signal?: AbortSignal;
  onLine: (line: string) => void;
  /** Called with the child process, so the watchdog can pause and resume it. */
  onSpawn?: (child: ChildProcess) => void;
}

export interface RunResult {
  code: number;
  cancelled: boolean;
}

/**
 * Runs a command without a shell (argument list, no injection risk).
 * On Unix the child leads a process group, so pausing/cancelling also reaches
 * its children (make, compilers).
 */
export function runCommand(command: string, args: string[], opts: RunOptions): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const unix = process.platform !== "win32";
    const child = spawn(command, args, {
      cwd: opts.cwd,
      env: { ...(opts.baseEnv ?? process.env), ...opts.env },
      stdio: ["ignore", "pipe", "pipe"],
      detached: unix,
      windowsHide: true,
    });
    let cancelled = false;
    const onAbort = () => {
      cancelled = true;
      signalTree(child, "SIGCONT");
      signalTree(child, "SIGTERM");
    };
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    opts.onSpawn?.(child);

    for (const stream of [child.stdout, child.stderr]) {
      let buf = "";
      stream.setEncoding("utf8");
      stream.on("data", (chunk: string) => {
        buf += chunk;
        const parts = buf.split(/\r?\n/);
        buf = parts.pop() ?? "";
        for (const l of parts) opts.onLine(l);
      });
      stream.on("end", () => {
        if (buf) opts.onLine(buf);
      });
    }

    child.on("error", (err) => {
      opts.signal?.removeEventListener("abort", onAbort);
      reject(err);
    });
    child.on("close", (code) => {
      opts.signal?.removeEventListener("abort", onAbort);
      resolve({ code: code ?? (cancelled ? 130 : 1), cancelled });
    });
  });
}

/** Sends a signal to the child's process group (Unix) or just the child (Windows). */
export function signalTree(child: ChildProcess, sig: NodeJS.Signals): void {
  if (!child.pid || child.exitCode !== null) return;
  try {
    if (process.platform !== "win32") process.kill(-child.pid, sig);
    else child.kill(sig);
  } catch {
    // the process already exited
  }
}

export async function md5File(path: string): Promise<string> {
  const hash = createHash("md5");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

export interface DownloadOptions {
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
}

/** Downloads to a temporary file and renames it at the end, so a half-written file is never left behind. */
export async function downloadFile(url: string, dest: string, opts: DownloadOptions): Promise<void> {
  const res = await fetch(url, { signal: opts.signal, redirect: "follow" });
  if (!res.ok || !res.body) throw new Error(`Download failed for ${url}: HTTP ${res.status}`);
  const total = Number(res.headers.get("content-length")) || 0;
  await mkdir(dirname(dest), { recursive: true });
  const tmp = `${dest}.part`;
  let received = 0;
  const body = Readable.fromWeb(res.body as never);
  body.on("data", (chunk: Buffer) => {
    received += chunk.length;
    if (total) opts.onProgress?.(Math.min(1, received / total));
  });
  await pipeline(body, createWriteStream(tmp));
  await rename(tmp, dest);
  opts.onProgress?.(1);
}
