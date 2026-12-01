import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, statfs, writeFile } from "node:fs/promises";
import os from "node:os";
import { dirname } from "node:path";
import type { Platform } from "../types.js";
import type { ExecResult, ProbeDeps } from "./collect.js";
import { toolEnv } from "./env.js";
import { parseMeminfoAvailable, parseVmStatAvailable, parseWslList } from "./parsers.js";


export function hostPlatform(): Platform {
  if (process.platform === "darwin") return "macos";
  if (process.platform === "win32") return "windows";
  return "linux";
}

/** Runs a command with the shared tool environment (see env.ts). */
export async function execHost(
  cmd: string,
  args: string[],
  opts: { timeoutMs?: number; env?: NodeJS.ProcessEnv } = {},
): Promise<ExecResult> {
  const env = opts.env ?? (await toolEnv());
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      { timeout: opts.timeoutMs ?? 15_000, env, maxBuffer: 16 * 1024 * 1024, encoding: "latin1" },
      (err, stdout) => {
        const code = err ? (typeof err.code === "number" ? err.code : 127) : 0;
        resolve({ code, stdout: Buffer.from(stdout, "latin1").toString("utf8") });
      },
    );
  });
}

async function diskFree(path: string): Promise<number> {
  let p = path;
  while (!existsSync(p) && dirname(p) !== p) p = dirname(p);
  const s = await statfs(p);
  return Number(s.bavail) * Number(s.bsize);
}

async function reachable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(8000) });
    return res.status < 500;
  } catch {
    return false;
  }
}

/** Probe dependencies for the local machine (Linux and macOS). */
export function hostProbeDeps(): ProbeDeps {
  return {
    platform: hostPlatform(),
    arch: os.arch(),
    exec: execHost,
    totalMem: () => os.totalmem(),
    freeMem: () => os.freemem(),
    diskFree,
    reachable,
    writeFile: (p, c) => writeFile(p, c),
    tmpDir: os.tmpdir(),
    home: os.homedir(),
  };
}

/** On Windows, lists the WSL distributions. */
export async function listWslDistros(): Promise<string[]> {
  const r = await new Promise<ExecResult>((resolve) =>
    execFile("wsl.exe", ["-l", "-q"], { encoding: "latin1", timeout: 15_000 }, (err, stdout) =>
      resolve({ code: err ? 1 : 0, stdout }),
    ),
  );
  return r.code === 0 ? parseWslList(r.stdout) : [];
}

/** Probe dependencies that run inside a WSL distribution. */
export async function wslProbeDeps(distro: string, distros: string[]): Promise<ProbeDeps> {
  const exec = (cmd: string, args: string[], opts: { timeoutMs?: number } = {}) =>
    execHost("wsl.exe", ["-d", distro, "--exec", cmd, ...args], opts);
  const home = (await exec("sh", ["-c", "echo $HOME"])).stdout.trim() || "/root";
  const arch = (await exec("uname", ["-m"])).stdout.trim() === "aarch64" ? "arm64" : "x64";
  const total = (await exec("cat", ["/proc/meminfo"])).stdout.match(/MemTotal:\s+(\d+)/)?.[1];
  return {
    platform: "linux",
    arch,
    exec,
    totalMem: () => Number(total ?? 0) * 1024,
    freeMem: () => 0,
    diskFree: async (path) => {
      const out = (await exec("df", ["-Pk", path.startsWith("/") ? dirname(path) : home])).stdout;
      const avail = out.trim().split("\n").at(-1)?.split(/\s+/)[3];
      return Number(avail ?? 0) * 1024;
    },
    reachable,
    writeFile: async (p, c) => {
      await exec("sh", ["-c", `cat > '${p.replace(/'/g, "")}' <<'EOF'\n${c}EOF`]);
    },
    tmpDir: "/tmp",
    home,
    wsl: { available: true, distros },
  };
}

/** Available RAM right now (for the watchdog). */
export async function availableMemory(): Promise<number> {
  try {
    if (process.platform === "linux") {
      return parseMeminfoAvailable(await readFile("/proc/meminfo", "utf8")) ?? os.freemem();
    }
    if (process.platform === "darwin") {
      const r = await execHost("vm_stat", []);
      return parseVmStatAvailable(r.stdout) ?? os.freemem();
    }
  } catch {
    // use the fallback
  }
  return os.freemem();
}
