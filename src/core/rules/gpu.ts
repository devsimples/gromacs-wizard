import type { Gpu, GpuBackend, MachineReport, VersionRequirements } from "../types.js";
import { atLeast } from "../version.js";

export interface GpuDecision {
  backend?: GpuBackend;
  gpu?: Gpu;
  /** Why there is no backend (when a GPU exists but will not be used). */
  reason?: string;
  warning?: string;
}

/**
 * Picks a GPU backend. GROMACS accepts one backend per build, so with GPUs from several
 * vendors the preference is NVIDIA > AMD > Intel > Apple (discrete before integrated).
 * Install guide recommendations: NVIDIA→CUDA, AMD→HIP/SYCL, Intel→SYCL, Apple→OpenCL.
 */
export function chooseGpuBackend(m: MachineReport, req: VersionRequirements): GpuDecision {
  const reasons: string[] = [];
  for (const vendor of ["nvidia", "amd", "intel", "apple"] as const) {
    const gpu = m.gpus.find((g) => g.vendor === vendor);
    if (!gpu) continue;
    const d = evaluate(gpu, m, req);
    if (d.backend) return d;
    if (d.reason) reasons.push(d.reason);
  }
  return reasons.length ? { reason: reasons.join(" ") } : {};
}

function evaluate(gpu: Gpu, m: MachineReport, req: VersionRequirements): GpuDecision {
  const t = m.toolchain;
  switch (gpu.vendor) {
    case "nvidia": {
      if (gpu.computeCapability && !atLeast(gpu.computeCapability, req.cudaComputeCapability)) {
        return {
          gpu,
          reason: `${gpu.model} has compute capability ${gpu.computeCapability}; GROMACS ${req.version} needs ${req.cudaComputeCapability} or higher.`,
        };
      }
      if (!t.nvcc?.version) {
        return { gpu, reason: `${gpu.model} found, but the CUDA toolkit (nvcc) is not installed.` };
      }
      if (!atLeast(t.nvcc.version, req.cuda)) {
        return {
          gpu,
          reason: `CUDA toolkit ${t.nvcc.version} is too old; GROMACS ${req.version} needs ${req.cuda} or newer.`,
        };
      }
      return { backend: "CUDA", gpu };
    }
    case "amd":
      if (!t.hipcc?.version) return { gpu, reason: `${gpu.model} found, but ROCm (hipcc) is not installed.` };
      if (!atLeast(t.hipcc.version, req.rocm))
        return { gpu, reason: `ROCm ${t.hipcc.version} is too old; the minimum is ${req.rocm}.` };
      return { backend: "HIP", gpu };
    case "intel":
      if (!t.icpx?.version)
        return { gpu, reason: `${gpu.model} found, but the oneAPI DPC++ compiler (icpx) is not installed.` };
      return { backend: "SYCL", gpu };
    case "apple":
      return {
        backend: "OpenCL",
        gpu,
        warning:
          "OpenCL is deprecated in GROMACS, but it is the only backend for Apple M-series GPUs. The alternative is a CPU-only build.",
      };
    default:
      return {};
  }
}
