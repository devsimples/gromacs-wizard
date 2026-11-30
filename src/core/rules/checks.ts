import type { CheckItem, MachineReport, VersionRequirements } from "../types.js";
import { atLeast } from "../version.js";
import { chooseGpuBackend } from "./gpu.js";
import { ramPerJob } from "./jobs.js";

const GiB = 1024 ** 3;

/**
 * Space needed to build from source (sources + build + install + regression tests).
 * Conservative; the only measurement so far is a CPU build on macOS that used 2 GB.
 * GPU builds take more.
 */
export const MIN_DISK_BYTES = 6 * GiB;
export const MIN_DISK_GPU_BYTES = 12 * GiB;

const SUPPORTED_ARCH = new Set(["x64", "arm64", "ppc64"]);

export function checkMachine(m: MachineReport, req: VersionRequirements): CheckItem[] {
  const items: CheckItem[] = [];
  const gpu = chooseGpuBackend(m, req);
  const t = m.toolchain;

  items.push(
    SUPPORTED_ARCH.has(m.os.arch)
      ? green("arch", "Architecture", `${m.os.arch} is supported by GROMACS.`)
      : {
          id: "arch",
          level: "red",
          title: "Architecture",
          detail: `The ${m.os.arch} architecture is not supported by this installer.`,
          fix: "Use a 64-bit computer (x86-64 or ARM64).",
        },
  );

  // On Windows everything happens inside WSL2.
  if (m.os.platform === "windows") {
    items.push(
      m.os.wsl?.available && m.os.wsl.distros.length > 0
        ? green("wsl", "WSL2", `Found distribution ${m.os.wsl.distros[0]}. GROMACS will be installed inside it.`)
        : {
            id: "wsl",
            level: "red",
            title: "WSL2",
            detail: "On Windows, GROMACS is installed inside WSL2 (Linux). WSL2 was not found.",
            fix: "Open PowerShell as administrator, run `wsl --install -d Ubuntu-24.04`, restart, and open this installer again.",
          },
    );
  }

  const minRam = ramPerJob(gpu.backend);
  items.push(
    m.memory.freeBytes >= minRam
      ? green("memory", "Memory", `${fmt(m.memory.freeBytes)} available of ${fmt(m.memory.totalBytes)}.`)
      : {
          id: "memory",
          level: "red",
          title: "Memory",
          detail: `Only ${fmt(m.memory.freeBytes)} available; building needs at least ${fmt(minRam)} for a single process.`,
          fix: "Close open programs (browser, IDE) and run the check again, or choose a ready-made package.",
        },
  );

  const minDisk = gpu.backend ? MIN_DISK_GPU_BYTES : MIN_DISK_BYTES;
  items.push(
    m.disk.freeBytes >= minDisk
      ? green("disk", "Disk", `${fmt(m.disk.freeBytes)} free in ${m.disk.path}.`)
      : {
          id: "disk",
          level: "red",
          title: "Disk",
          detail: `Only ${fmt(m.disk.freeBytes)} free in ${m.disk.path}; about ${fmt(minDisk)} is needed.`,
          fix: "Free some space or choose another installation folder.",
        },
  );

  items.push(
    m.network?.gromacsReachable === false
      ? {
          id: "network",
          level: "red",
          title: "Network",
          detail: "Could not reach ftp.gromacs.org.",
          fix: "Check your internet connection or your institution's proxy and run the check again.",
        }
      : green("network", "Network", "GROMACS servers are reachable."),
  );

  const gccOk = atLeast(t.gcc?.version, req.gcc) && !t.clang?.apple;
  const clangOk = atLeast(t.clang?.version, req.clang);
  items.push(
    gccOk || clangOk
      ? green("compiler", "C++ compiler", describeCompiler(m))
      : {
          id: "compiler",
          level: "yellow",
          title: "C++ compiler",
          detail: `${describeCompiler(m)} GROMACS ${req.version} needs GCC ${req.gcc}+ or Clang ${req.clang}+.`,
          fix: "The installer sets up a recent compiler in its own environment (conda-forge), without touching your system.",
        },
  );

  items.push(
    atLeast(t.cmake?.version, req.cmake)
      ? green("cmake", "CMake", `CMake ${t.cmake?.version}.`)
      : {
          id: "cmake",
          level: "yellow",
          title: "CMake",
          detail: t.cmake?.version
            ? `CMake ${t.cmake.version} is too old; the minimum is ${req.cmake}.`
            : `CMake not found; the minimum is ${req.cmake}.`,
          fix: "The installer sets up CMake in its own environment.",
        },
  );

  const missing = (["make", "tar", "perl"] as const).filter((k) => !t[k]);
  items.push(
    missing.length === 0
      ? green("buildtools", "Build tools", "make, tar and perl found.")
      : {
          id: "buildtools",
          level: "yellow",
          title: "Build tools",
          detail: `Not found: ${missing.join(", ")}.`,
          fix: "The installer sets up these tools in its own environment.",
        },
  );

  if (m.os.platform === "macos") {
    items.push(
      t.openmp
        ? green("openmp", "OpenMP", "The compiler supports OpenMP.")
        : {
            id: "openmp",
            level: "yellow",
            title: "OpenMP",
            detail: "Apple's Clang has no OpenMP, and without it the GROMACS configuration stops on macOS.",
            fix: "The installer uses a Clang with OpenMP (llvm-openmp) in its own environment.",
          },
    );
  }

  if (gpu.backend) {
    items.push({
      id: "gpu",
      level: gpu.warning ? "yellow" : "green",
      title: "GPU",
      detail: `${gpu.gpu?.model}: acceleration via ${gpu.backend}.${gpu.warning ? ` ${gpu.warning}` : ""}`,
      ...(gpu.warning ? { fix: "You can turn the GPU off on the Features screen and install for CPU only." } : {}),
    });
  } else if (gpu.reason) {
    items.push({
      id: "gpu",
      level: "yellow",
      title: "GPU",
      detail: `${gpu.reason} The installation will continue for CPU only.`,
      fix: gpuFix(m),
    });
  } else {
    items.push(green("gpu", "GPU", "No compatible GPU found; the installation will be CPU only."));
  }

  if (m.power?.onBattery) {
    items.push({
      id: "power",
      level: "yellow",
      title: "Power",
      detail: `The laptop is on battery${m.power.percent !== undefined ? ` (${m.power.percent}%)` : ""}. Building uses a lot of power.`,
      fix: "Plug in the charger before starting.",
    });
  }

  if (m.existingGromacs) {
    items.push(
      green(
        "existing",
        "Existing GROMACS",
        `Version ${m.existingGromacs.version} at ${m.existingGromacs.path}. The new installation goes next to it, without overwriting it.`,
      ),
    );
  }

  return items;
}

export function canProceed(items: CheckItem[]): boolean {
  return items.every((i) => i.level !== "red");
}

function green(id: string, title: string, detail: string): CheckItem {
  return { id, level: "green", title, detail };
}

function describeCompiler(m: MachineReport): string {
  const t = m.toolchain;
  const parts: string[] = [];
  if (t.gcc?.version && !t.clang?.apple) parts.push(`GCC ${t.gcc.version}`);
  if (t.clang?.version) parts.push(`${t.clang.apple ? "Apple Clang" : "Clang"} ${t.clang.version}`);
  return parts.length ? `Found: ${parts.join(", ")}.` : "No C++ compiler found.";
}

function gpuFix(m: MachineReport): string {
  const vendor = m.gpus[0]?.vendor;
  if (vendor === "nvidia")
    return "Install the CUDA toolkit (developer.nvidia.com/cuda-downloads) and run the check again, or use the conda-forge package, which includes CUDA for Linux x86-64.";
  if (vendor === "amd") return "Install ROCm (rocm.docs.amd.com) and run the check again.";
  if (vendor === "intel") return "Install the Intel oneAPI Base Toolkit and run the check again.";
  return "Update the GPU driver and run the check again.";
}

export function fmt(bytes: number): string {
  return `${(bytes / GiB).toFixed(1)} GB`;
}
