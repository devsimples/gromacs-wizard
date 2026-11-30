// Types shared by probe, rules, runner, AI, CLI and UI.

export type Platform = "linux" | "macos" | "windows";
export type GpuVendor = "nvidia" | "amd" | "intel" | "apple" | "unknown";
export type CpuVendor = "intel" | "amd" | "apple" | "arm" | "unknown";

export interface Gpu {
  vendor: GpuVendor;
  model: string;
  vramBytes?: number;
  driver?: string;
  /** NVIDIA compute capability, e.g. "8.6". */
  computeCapability?: string;
  /** AMD architecture, e.g. "gfx90a". */
  amdArch?: string;
}

export interface ToolInfo {
  path?: string;
  version?: string;
}

export interface MachineReport {
  os: {
    platform: Platform;
    release: string;
    arch: string;
    distro?: string;
    /** Windows only. */
    wsl?: { available: boolean; distros: string[] };
  };
  cpu: {
    model: string;
    vendor: CpuVendor;
    physicalCores: number;
    logicalCores: number;
    flags: string[];
  };
  memory: { totalBytes: number; freeBytes: number };
  disk: { path: string; freeBytes: number };
  gpus: Gpu[];
  toolchain: {
    gcc?: ToolInfo;
    clang?: ToolInfo & { apple?: boolean };
    cmake?: ToolInfo;
    make?: ToolInfo;
    ninja?: ToolInfo;
    git?: ToolInfo;
    curl?: ToolInfo;
    tar?: ToolInfo;
    perl?: ToolInfo;
    python?: ToolInfo;
    nvcc?: ToolInfo;
    hipcc?: ToolInfo;
    icpx?: ToolInfo;
    mpicc?: ToolInfo;
    /** The default C++ compiler can build with OpenMP. */
    openmp?: boolean;
    hdf5?: ToolInfo;
    hwloc?: ToolInfo;
  };
  packageManagers: {
    brew?: boolean;
    conda?: boolean;
    micromamba?: boolean;
    apt?: boolean;
    dnf?: boolean;
  };
  existingGromacs?: { path: string; version: string };
  power?: { onBattery: boolean; percent?: number };
  network?: { gromacsReachable: boolean };
}

/** Minimum requirements of a GROMACS version, read from CMakeLists.txt. */
export interface VersionRequirements {
  version: string;
  cmake: string;
  gcc: string;
  clang: string;
  cuda: string;
  cudaComputeCapability: string;
  opencl: string;
  rocm: string;
  oneapi: string;
  hdf5: string;
}

export type GpuBackend = "CUDA" | "HIP" | "SYCL" | "OpenCL";

export type FeatureId =
  | "gpu"
  | "mpi"
  | "double"
  | "plumed"
  | "colvars"
  | "h5md"
  | "nnpot"
  | "hwloc"
  | "regressionTests"
  | "gmxapi";

export interface Paths {
  /** Installer working folder: downloads, builds, private environment. */
  workRoot: string;
  /** Parent folder of GROMACS installations. */
  installRoot: string;
}

export interface Choices {
  features: Partial<Record<FeatureId, boolean>>;
  method?: InstallMethod;
  version: string;
  /** Forced build jobs (validated against physical cores). */
  jobs?: number;
  /** Advanced options forced by the user (or by an approved AI patch). */
  overrides?: Record<string, string>;
}

export type InstallMethod = "source" | "conda" | "brew";

export type CheckLevel = "red" | "yellow" | "green";

export interface CheckItem {
  id: string;
  level: CheckLevel;
  title: string;
  detail: string;
  fix?: string;
}

export interface FeatureAvailability {
  id: FeatureId;
  available: boolean;
  defaultOn: boolean;
  reason?: string;
}

export interface Plan {
  method: InstallMethod;
  version: string;
  variant: string;
  installPrefix: string;
  buildDir: string;
  sourceDir: string;
  gpuBackend?: GpuBackend;
  cmakeOptions: Record<string, string>;
  jobs: number;
  warnings: string[];
  steps: Step[];
  /** Private conda-forge environment of the installer (compiler, CMake, ...), when used. */
  envDir?: string;
  /** Installed executable name: gmx, gmx_mpi, gmx_d, gmx_mpi_d. */
  binary: string;
  /** How to activate GROMACS in a new terminal. */
  activation: string;
}

export type StepId =
  | "bootstrap"
  | "toolchain"
  | "download"
  | "verify"
  | "extract"
  | "configure"
  | "build"
  | "test"
  | "install"
  | "smoke";

export interface Step {
  id: StepId;
  label: string;
  /** Command without a shell: executable + arguments. Absent in internal steps (download/verify). */
  command?: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  /** For internal steps. */
  url?: string;
  file?: string;
  md5?: string;
  /** CPU/RAM-heavy step: the memory watchdog applies. */
  heavy?: boolean;
  /** Can be repeated without side effects (resume after an interruption). */
  resumable: boolean;
}
