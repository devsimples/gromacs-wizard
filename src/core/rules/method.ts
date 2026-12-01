import type { FeatureId, InstallMethod, MachineReport, VersionRequirements } from "../types.js";
import { chooseGpuBackend } from "./gpu.js";

const GiB = 1024 ** 3;

/** Features the binary packages do not offer (or do not guarantee). */
export const SOURCE_ONLY: FeatureId[] = ["plumed", "h5md", "nnpot", "gmxapi", "hwloc"];

export interface MethodRecommendation {
  method: InstallMethod;
  reason: string;
}

export function recommendMethod(
  m: MachineReport,
  features: Partial<Record<FeatureId, boolean>>,
  req: VersionRequirements,
): MethodRecommendation {
  const binary = binaryMethod(m);
  const special = SOURCE_ONLY.filter((f) => features[f]);
  if (special.length) {
    return { method: "source", reason: `The features you chose (${special.join(", ")}) require building from source.` };
  }

  const gpu = chooseGpuBackend(m, req);
  const wantsGpu = features.gpu !== false;
  if (wantsGpu && gpu.backend && gpu.backend !== "OpenCL") {
    return { method: "source", reason: `Building from source makes full use of your GPU (${gpu.backend}) and CPU.` };
  }

  const nvidiaWithoutToolkit = m.gpus.some((g) => g.vendor === "nvidia") && !m.toolchain.nvcc;
  if (wantsGpu && nvidiaWithoutToolkit && m.os.platform !== "macos" && m.os.arch === "x64") {
    return {
      method: "conda",
      reason:
        "You have an NVIDIA GPU but no CUDA toolkit. The conda-forge package already includes CUDA for Linux x86-64.",
    };
  }

  const modest = m.cpu.physicalCores < 4 || m.memory.totalBytes < 8 * GiB;
  if (modest) {
    return {
      method: binary,
      reason: "This machine has limited resources: a ready-made package avoids a long, heavy build.",
    };
  }

  if (binary === "brew") {
    return { method: "brew", reason: "Homebrew already has GROMACS built for your Mac; it is the fastest way." };
  }

  return { method: "source", reason: "Building from source produces a GROMACS optimized for your processor." };
}

function binaryMethod(m: MachineReport): InstallMethod {
  return m.os.platform === "macos" && m.packageManagers.brew ? "brew" : "conda";
}
