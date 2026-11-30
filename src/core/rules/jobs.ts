import type { GpuBackend, MachineReport } from "../types.js";

const GiB = 1024 ** 3;

/**
 * RAM reserved per compile job. Conservative values, to be calibrated by measuring
 * real builds. CUDA/HIP/SYCL sources use much more memory.
 */
export function ramPerJob(backend?: GpuBackend): number {
  if (backend === "CUDA" || backend === "HIP" || backend === "SYCL") return 3 * GiB;
  return 1.5 * GiB;
}

/** `make -j N`: limited by physical cores and available RAM. At least 1. */
export function buildJobs(m: MachineReport, backend?: GpuBackend): number {
  const byRam = Math.floor(m.memory.freeBytes / ramPerJob(backend));
  return Math.max(1, Math.min(m.cpu.physicalCores, byRam));
}
