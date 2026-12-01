import { describe, expect, it } from "vitest";
import { collectMachineReport, type ProbeDeps } from "./collect.js";

const GiB = 1024 ** 3;

function fakeDeps(
  platform: ProbeDeps["platform"],
  arch: string,
  answers: Record<string, string>,
  failing: string[] = [],
): ProbeDeps {
  return {
    platform,
    arch,
    exec: async (cmd, args) => {
      const key = [cmd, ...args].join(" ");
      if (failing.some((f) => key.startsWith(f))) return { code: 1, stdout: "" };
      const hit = Object.entries(answers).find(([k]) => key === k || key.startsWith(`${k} `));
      return hit ? { code: 0, stdout: hit[1] } : { code: 127, stdout: "" };
    },
    totalMem: () => 64 * GiB,
    diskFree: async () => 300 * GiB,
    reachable: async () => true,
    writeFile: async () => {},
    tmpDir: "/tmp",
    home: "/home/ana",
  };
}

const cpuinfo = [0, 1, 2, 3]
  .map(
    (i) =>
      `processor\t: ${i}\nvendor_id\t: GenuineIntel\nmodel name\t: Intel(R) Core(TM) i9-12900K\nphysical id\t: 0\ncore id\t\t: ${i % 2}\nflags\t\t: sse2 avx avx2 fma\n`,
  )
  .join("\n");

describe("collectMachineReport (Linux with NVIDIA)", () => {
  it("gathers CPU, available memory, distro, GPU, compilers and CUDA", async () => {
    const deps = fakeDeps("linux", "x64", {
      "cat /proc/cpuinfo": cpuinfo,
      "cat /proc/meminfo": "MemTotal: 65536000 kB\nMemAvailable:   40960000 kB\n",
      "cat /etc/os-release": 'PRETTY_NAME="Ubuntu 24.04.1 LTS"\n',
      "nvidia-smi --query-gpu=name,memory.total,driver_version,compute_cap --format=csv,noheader,nounits":
        "NVIDIA GeForce RTX 4090, 24564, 560.35.03, 8.9\n",
      "gcc --version": "gcc (Ubuntu 13.2.0-23ubuntu4) 13.2.0\n",
      "cmake --version": "cmake version 3.28.3\n",
      "nvcc --version": "Cuda compilation tools, release 12.6, V12.6.68\n",
      "make --version": "GNU Make 4.3\n",
      "tar --version": "tar (GNU tar) 1.35\n",
      "perl --version": "This is perl 5, version 38, subversion 2 (v5.38.2)\n",
      "which nvcc": "/usr/local/cuda/bin/nvcc\n",
      "which apt-get": "/usr/bin/apt-get\n",
      "c++ -fopenmp": "",
    });
    const r = await collectMachineReport(deps, { installRoot: "/home/ana/gromacs" });
    expect(r.os).toMatchObject({ platform: "linux", arch: "x64", distro: "Ubuntu 24.04.1 LTS" });
    expect(r.cpu).toMatchObject({ vendor: "intel", physicalCores: 2, logicalCores: 4 });
    expect(r.memory).toEqual({ totalBytes: 64 * GiB, freeBytes: 40960000 * 1024 });
    expect(r.gpus[0]).toMatchObject({ vendor: "nvidia", computeCapability: "8.9" });
    expect(r.toolchain.gcc?.version).toBe("13.2.0");
    expect(r.toolchain.nvcc).toEqual({ version: "12.6", path: "/usr/local/cuda/bin/nvcc" });
    expect(r.toolchain.openmp).toBe(true);
    expect(r.packageManagers.apt).toBe(true);
    expect(r.network?.gromacsReachable).toBe(true);
    expect(r.existingGromacs).toBeUndefined();
  });
});

describe("collectMachineReport (macOS Apple Silicon)", () => {
  it("recognizes Apple Clang without OpenMP, an Apple GPU, battery power and Homebrew", async () => {
    const deps = fakeDeps(
      "macos",
      "arm64",
      {
        "sysctl -n machdep.cpu.brand_string": "Apple M2 Pro\n",
        "sysctl -n hw.physicalcpu": "10\n",
        "sysctl -n hw.logicalcpu": "10\n",
        "sw_vers -productVersion": "26.1\n",
        vm_stat:
          "Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free: 1000.\nPages inactive: 3000.\nPages speculative: 0.\n",
        "system_profiler -json SPDisplaysDataType": JSON.stringify({
          SPDisplaysDataType: [{ sppci_model: "Apple M2 Pro" }],
        }),
        "gcc --version": "Apple clang version 17.0.0 (clang-1700.0.13.5)\n",
        "clang --version": "Apple clang version 17.0.0 (clang-1700.0.13.5)\n",
        "pmset -g batt": "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t71%; discharging\n",
        "which brew": "/opt/homebrew/bin/brew\n",
        "make --version": "GNU Make 3.81\n",
      },
      ["c++ -fopenmp"],
    );
    const r = await collectMachineReport(deps, { installRoot: "/Users/ana/gromacs" });
    expect(r.cpu).toMatchObject({ vendor: "apple", model: "Apple M2 Pro", physicalCores: 10, flags: ["neon"] });
    expect(r.memory.freeBytes).toBe(4000 * 16384);
    expect(r.gpus).toEqual([{ vendor: "apple", model: "Apple M2 Pro" }]);
    expect(r.toolchain.gcc).toBeUndefined();
    expect(r.toolchain.clang).toMatchObject({ version: "17.0.0", apple: true });
    expect(r.toolchain.openmp).toBe(false);
    expect(r.power).toEqual({ onBattery: true, percent: 71 });
    expect(r.packageManagers.brew).toBe(true);
  });
});
