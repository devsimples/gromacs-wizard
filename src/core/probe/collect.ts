import { posix } from "node:path";
import type { Gpu, MachineReport, Platform, ToolInfo } from "../types.js";
import {
  cpuVendorFrom,
  firstVersion,
  parseCmakeVersion,
  parseCompilerVersion,
  parseCpuinfo,
  parseGmxVersion,
  parseHipccVersion,
  parseIcpxVersion,
  parseLspciGpus,
  parseMacCpuFlags,
  parseMeminfoAvailable,
  parseNvccVersion,
  parseNvidiaSmi,
  parseOsRelease,
  parsePmset,
  parseRocminfoArchs,
  parseSystemProfilerDisplays,
  parseVmStatAvailable,
} from "./parsers.js";

export interface ExecResult {
  code: number;
  stdout: string;
}

/**
 * Boundary with the system. On Windows, `exec` runs commands inside WSL,
 * and the report describes the Linux where GROMACS will be installed.
 */
export interface ProbeDeps {
  platform: Platform;
  arch: string;
  exec: (cmd: string, args: string[], opts?: { timeoutMs?: number }) => Promise<ExecResult>;
  totalMem: () => number;
  diskFree: (path: string) => Promise<number>;
  reachable: (url: string) => Promise<boolean>;
  writeFile: (path: string, content: string) => Promise<void>;
  tmpDir: string;
  home: string;
  wsl?: { available: boolean; distros: string[] };
  /** Available RAM outside Linux/macOS (fallback). */
  freeMem?: () => number;
}

export const NVIDIA_QUERY = [
  "--query-gpu=name,memory.total,driver_version,compute_cap",
  "--format=csv,noheader,nounits",
];

export async function collectMachineReport(
  deps: ProbeDeps,
  opts: { installRoot: string },
): Promise<MachineReport> {
  const run = async (cmd: string, ...args: string[]) => {
    try {
      const r = await deps.exec(cmd, args, { timeoutMs: 15_000 });
      return r.code === 0 ? r.stdout : undefined;
    } catch {
      return undefined;
    }
  };
  const linuxLike = deps.platform !== "macos";

  const [cpu, memoryFree, distro, release] = await Promise.all([
    linuxLike ? linuxCpu(run) : macCpu(run, deps.arch),
    linuxLike
      ? run("cat", "/proc/meminfo").then((t) => (t ? parseMeminfoAvailable(t) : undefined))
      : run("vm_stat").then((t) => (t ? parseVmStatAvailable(t) : undefined)),
    linuxLike
      ? run("cat", "/etc/os-release").then((t) => (t ? parseOsRelease(t) : undefined))
      : run("sw_vers", "-productVersion").then((t) => (t ? `macOS ${t.trim()}` : undefined)),
    run("uname", "-r"),
  ]);

  const [gpus, toolchain, packageManagers, existingGromacs, power, diskFree, reachable] = await Promise.all([
    detectGpus(run, deps.platform),
    detectToolchain(run, deps),
    detectPackageManagers(run),
    detectGromacs(run),
    detectPower(run, deps.platform),
    deps.diskFree(opts.installRoot),
    deps.reachable("https://ftp.gromacs.org/"),
  ]);

  return {
    os: {
      platform: deps.platform,
      release: release?.trim() ?? "",
      arch: deps.arch,
      ...(distro ? { distro } : {}),
      ...(deps.wsl ? { wsl: deps.wsl } : {}),
    },
    cpu,
    memory: { totalBytes: deps.totalMem(), freeBytes: memoryFree ?? deps.freeMem?.() ?? 0 },
    disk: { path: opts.installRoot, freeBytes: diskFree },
    gpus,
    toolchain,
    packageManagers,
    ...(existingGromacs ? { existingGromacs } : {}),
    ...(power ? { power } : {}),
    network: { gromacsReachable: reachable },
  };
}

type Run = (cmd: string, ...args: string[]) => Promise<string | undefined>;

async function linuxCpu(run: Run): Promise<MachineReport["cpu"]> {
  const text = (await run("cat", "/proc/cpuinfo")) ?? "";
  const info = parseCpuinfo(text);
  return { ...info, physicalCores: Math.max(1, info.physicalCores), logicalCores: Math.max(1, info.logicalCores) };
}

async function macCpu(run: Run, arch: string): Promise<MachineReport["cpu"]> {
  const [brand, phys, logical, features, leaf7] = await Promise.all([
    run("sysctl", "-n", "machdep.cpu.brand_string"),
    run("sysctl", "-n", "hw.physicalcpu"),
    run("sysctl", "-n", "hw.logicalcpu"),
    arch === "arm64" ? Promise.resolve(undefined) : run("sysctl", "-n", "machdep.cpu.features"),
    arch === "arm64" ? Promise.resolve(undefined) : run("sysctl", "-n", "machdep.cpu.leaf7_features"),
  ]);
  const model = brand?.trim() || "unknown";
  return {
    model,
    vendor: arch === "arm64" ? "apple" : cpuVendorFrom(model),
    physicalCores: Number(phys) || 1,
    logicalCores: Number(logical) || Number(phys) || 1,
    flags: arch === "arm64" ? ["neon"] : parseMacCpuFlags(features ?? "", leaf7 ?? ""),
  };
}

async function detectGpus(run: Run, platform: Platform): Promise<Gpu[]> {
  if (platform === "macos") {
    const json = await run("system_profiler", "-json", "SPDisplaysDataType");
    return json ? parseSystemProfilerDisplays(json) : [];
  }
  const gpus: Gpu[] = [];
  const smi = await run("nvidia-smi", ...NVIDIA_QUERY);
  if (smi) gpus.push(...parseNvidiaSmi(smi));
  const lspci = await run("lspci");
  if (lspci) {
    for (const g of parseLspciGpus(lspci)) {
      if (g.vendor === "nvidia" && gpus.some((x) => x.vendor === "nvidia")) continue;
      gpus.push(g);
    }
  }
  const amd = gpus.filter((g) => g.vendor === "amd");
  if (amd.length) {
    const archs = parseRocminfoArchs((await run("rocminfo")) ?? "");
    amd.forEach((g, i) => {
      const a = archs[i] ?? archs[0];
      if (a) g.amdArch = a;
    });
  }
  return gpus;
}

async function detectToolchain(run: Run, deps: ProbeDeps): Promise<MachineReport["toolchain"]> {
  const tool = async (name: string, parse: (o: string) => string | undefined = firstVersion, ...args: string[]) => {
    const out = await run(name, ...(args.length ? args : ["--version"]));
    if (out === undefined) return undefined;
    const version = parse(out);
    const path = (await run("which", name))?.trim();
    const info: ToolInfo = {};
    if (version) info.version = version;
    if (path) info.path = path;
    return info;
  };

  const [gccOut, clangOut] = await Promise.all([run("gcc", "--version"), run("clang", "--version")]);
  const gcc = gccOut ? parseCompilerVersion(gccOut) : undefined;
  const clang = clangOut ? parseCompilerVersion(clangOut) : undefined;

  const [cmake, make, ninja, git, curl, tar, perl, python, nvcc, hipcc, icpx, mpicc, hdf5, hwloc] =
    await Promise.all([
      tool("cmake", parseCmakeVersion),
      tool("make"),
      tool("ninja"),
      tool("git"),
      tool("curl"),
      tool("tar"),
      tool("perl"),
      tool("python3"),
      tool("nvcc", parseNvccVersion),
      tool("hipcc", parseHipccVersion),
      tool("icpx", parseIcpxVersion),
      tool("mpicc"),
      run("pkg-config", "--modversion", "hdf5").then((o) => (o ? { version: o.trim() } : undefined)),
      run("pkg-config", "--modversion", "hwloc").then((o) => (o ? { version: o.trim() } : undefined)),
    ]);

  const t: MachineReport["toolchain"] = { openmp: await hasOpenMP(run, deps) };
  if (gcc?.kind === "gcc") t.gcc = { version: gcc.version };
  const clangInfo = clang ?? (gcc && gcc.kind !== "gcc" ? gcc : undefined);
  if (clangInfo) t.clang = { version: clangInfo.version, apple: clangInfo.kind === "apple-clang" };
  const entries = { cmake, make, ninja, git, curl, tar, perl, python, nvcc, hipcc, icpx, mpicc, hdf5, hwloc };
  for (const [k, v] of Object.entries(entries)) {
    if (v) (t as Record<string, ToolInfo>)[k] = v;
  }
  return t;
}

const OMP_TEST = "#include <omp.h>\nint main() { return omp_get_max_threads() > 0 ? 0 : 1; }\n";

async function hasOpenMP(run: Run, deps: ProbeDeps): Promise<boolean> {
  const src = posix.join(deps.tmpDir, "gw-omp-test.cpp");
  try {
    await deps.writeFile(src, OMP_TEST);
  } catch {
    return false;
  }
  const out = await run("c++", "-fopenmp", src, "-o", posix.join(deps.tmpDir, "gw-omp-test"));
  return out !== undefined;
}

async function detectPackageManagers(run: Run): Promise<MachineReport["packageManagers"]> {
  const has = async (name: string) => Boolean(await run("which", name));
  const [brew, conda, micromamba, apt, dnf] = await Promise.all([
    has("brew"),
    has("conda"),
    has("micromamba"),
    has("apt-get"),
    has("dnf"),
  ]);
  return { brew, conda, micromamba, apt, dnf };
}

async function detectGromacs(run: Run): Promise<MachineReport["existingGromacs"]> {
  const path = (await run("which", "gmx"))?.trim();
  if (!path) return undefined;
  const version = parseGmxVersion((await run("gmx", "--version")) ?? "");
  return version ? { path, version } : undefined;
}

async function detectPower(run: Run, platform: Platform): Promise<MachineReport["power"]> {
  if (platform === "macos") {
    const out = await run("pmset", "-g", "batt");
    return out && /InternalBattery/.test(out) ? parsePmset(out) : undefined;
  }
  const status = await run("cat", "/sys/class/power_supply/BAT0/status");
  if (!status) return undefined;
  const cap = await run("cat", "/sys/class/power_supply/BAT0/capacity");
  const onBattery = /Discharging/i.test(status);
  return cap ? { onBattery, percent: Number(cap.trim()) } : { onBattery };
}
