// MachineReport builder for tests: an ordinary Linux x86 workstation without a GPU.
import type { MachineReport } from "./types.js";

const GiB = 1024 ** 3;

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

export function machine(over: DeepPartial<MachineReport> = {}): MachineReport {
  const base: MachineReport = {
    os: { platform: "linux", release: "6.8.0", arch: "x64", distro: "Ubuntu 24.04.1 LTS" },
    cpu: {
      model: "AMD Ryzen 9 7950X",
      vendor: "amd",
      physicalCores: 16,
      logicalCores: 32,
      flags: ["sse2", "sse4_1", "avx", "avx2", "fma", "avx512f"],
    },
    memory: { totalBytes: 64 * GiB, freeBytes: 48 * GiB },
    disk: { path: "/home/ana", freeBytes: 200 * GiB },
    gpus: [],
    toolchain: {
      gcc: { version: "13.2.0" },
      cmake: { version: "3.28.3" },
      make: { version: "4.3" },
      git: { version: "2.43.0" },
      curl: { version: "8.5.0" },
      tar: { version: "1.35" },
      perl: { version: "5.38.2" },
      openmp: true,
    },
    packageManagers: { apt: true },
    network: { gromacsReachable: true },
  };
  return merge(base, over) as MachineReport;
}

export { GiB };

function merge(a: unknown, b: unknown): unknown {
  if (Array.isArray(b)) return b;
  if (b && typeof b === "object" && a && typeof a === "object" && !Array.isArray(a)) {
    const out: Record<string, unknown> = { ...(a as Record<string, unknown>) };
    for (const [k, v] of Object.entries(b)) out[k] = merge(out[k], v);
    return out;
  }
  return b === undefined ? a : b;
}
