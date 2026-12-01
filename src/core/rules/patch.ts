import type { FeatureId, InstallMethod, MachineReport } from "../types.js";

/** Structured change proposed by the AI (or by the user under "Advanced"). */
export interface PlanPatch {
  features?: Partial<Record<FeatureId, boolean>>;
  overrides?: Record<string, string>;
  jobs?: number;
  method?: InstallMethod;
}

export interface PatchValidation {
  ok: boolean;
  errors: string[];
}

const ON_OFF = /^(ON|OFF)$/;

/**
 * CMake options that may be changed, each with its accepted values.
 * Everything else is refused: free-form compiler flags, paths and any text
 * that could turn into a command.
 */
export const ALLOWED_OVERRIDES: Record<string, RegExp> = {
  // GMX_GPU, GMX_MPI and GMX_DOUBLE are not here on purpose: they are features, and they also
  // decide the variant folder and the executable name (gmx, gmx_mpi, gmx_d). Changing them as raw
  // options would make the final check look for the wrong executable after a full build.
  GMX_SIMD:
    /^(None|SSE2|SSE4\.1|AVX_128_FMA|AVX_256|AVX2_128|AVX2_256|AVX_512|ARM_NEON_ASIMD|ARM_SVE|IBM_VSX|Reference)$/,
  GMX_FFT_LIBRARY: /^(fftw3|mkl|fftpack)$/,
  GMX_GPU_FFT_LIBRARY: /^(cuFFT|VkFFT|rocFFT|MKL|clFFT|BBFFT)$/,
  CMAKE_CUDA_ARCHITECTURES: /^(all|native|\d{2,3}(;\d{2,3})*)$/,
  GMX_HIP_TARGET_ARCH: /^gfx[0-9a-f]+(,gfx[0-9a-f]+)*$/,
  GMX_USE_COLVARS: /^(internal|none)$/,
  GMX_GPU_NB_CLUSTER_SIZE: /^(4|8)$/,
  GMX_HWLOC: ON_OFF,
  GMX_USE_PLUMED: ON_OFF,
  GMX_BUILD_OWN_FFTW: ON_OFF,
  GMX_OPENMP: ON_OFF,
};

/** CMake options that belong to a feature, with the feature to use instead. */
const FEATURE_OWNED: Record<string, string> = {
  GMX_GPU: "GPU acceleration",
  GMX_MPI: "MPI",
  GMX_DOUBLE: "Double precision",
};

const FEATURES: FeatureId[] = [
  "gpu",
  "mpi",
  "double",
  "plumed",
  "colvars",
  "h5md",
  "nnpot",
  "hwloc",
  "regressionTests",
  "gmxapi",
];
const METHODS: InstallMethod[] = ["source", "conda", "brew"];

export function validatePatch(patch: PlanPatch, m: MachineReport): PatchValidation {
  const errors: string[] = [];

  for (const [key, value] of Object.entries(patch.overrides ?? {})) {
    const rule = ALLOWED_OVERRIDES[key];
    const owner = FEATURE_OWNED[key];
    if (owner) errors.push(`${key} is controlled by the "${owner}" feature; turn that feature on or off instead.`);
    else if (!rule) errors.push(`The installer does not allow changing ${key}.`);
    else if (typeof value !== "string" || !rule.test(value))
      errors.push(`Invalid value for ${key}: ${JSON.stringify(value)}.`);
  }

  for (const [key, value] of Object.entries(patch.features ?? {})) {
    if (!FEATURES.includes(key as FeatureId)) errors.push(`Unknown feature: ${key}.`);
    else if (typeof value !== "boolean") errors.push(`Feature ${key} must be true or false.`);
  }

  if (patch.jobs !== undefined) {
    const ok = Number.isInteger(patch.jobs) && patch.jobs >= 1 && patch.jobs <= m.cpu.physicalCores;
    if (!ok) errors.push(`Build jobs must be between 1 and ${m.cpu.physicalCores}.`);
  }

  if (patch.method !== undefined && !METHODS.includes(patch.method)) {
    errors.push(`Unknown method: ${String(patch.method)}.`);
  }

  return { ok: errors.length === 0, errors };
}
