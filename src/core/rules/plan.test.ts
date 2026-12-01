import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { requirementsFor } from "../requirements.js";
import { machine } from "../testing.js";
import type { Choices, MachineReport } from "../types.js";
import { decide } from "./plan.js";

const req = requirementsFor("2026.4");
const paths = { workRoot: "/home/ana/.gromacs-wizard", installRoot: "/home/ana/gromacs" };
const base: Choices = { version: "2026.4", method: "source", features: { regressionTests: true, colvars: true } };
const plan = (m: MachineReport, c: Partial<Choices> = {}) =>
  decide(m, { ...base, ...c, features: { ...base.features, ...c.features } }, req, paths);
const rtx = machine({
  gpus: [{ vendor: "nvidia", model: "RTX 3080", computeCapability: "8.6" }],
  toolchain: { nvcc: { version: "12.4" } },
});
const VALID_CMAKE_NAME = /^[A-Z][A-Z0-9_]*$/;

describe("decide (build from source)", () => {
  it("builds the default CPU plan with its own FFTW, tests and a prefix per version and variant", () => {
    const p = plan(machine());
    expect(p.installPrefix).toBe("/home/ana/gromacs/2026.4-cpu");
    expect(p.cmakeOptions).toMatchObject({
      CMAKE_INSTALL_PREFIX: "/home/ana/gromacs/2026.4-cpu",
      CMAKE_BUILD_TYPE: "Release",
      GMX_BUILD_OWN_FFTW: "ON",
      REGRESSIONTEST_DOWNLOAD: "ON",
      GMX_GPU: "OFF",
    });
    expect(p.steps.map((s) => s.id)).toEqual([
      "download",
      "verify",
      "extract",
      "configure",
      "build",
      "test",
      "install",
      "smoke",
    ]);
  });

  it("uses CUDA for the detected GPU architecture only", () => {
    const p = plan(rtx, { features: { gpu: true } });
    expect(p.cmakeOptions).toMatchObject({ GMX_GPU: "CUDA", CMAKE_CUDA_ARCHITECTURES: "86" });
    expect(p.installPrefix).toMatch(/2026\.4-cuda$/);
  });

  it("installs CPU-only when the user turns the GPU off", () => {
    expect(plan(rtx, { features: { gpu: false } }).cmakeOptions.GMX_GPU).toBe("OFF");
  });

  it("configures HIP with the detected AMD architecture", () => {
    const m = machine({
      gpus: [{ vendor: "amd", model: "MI210", amdArch: "gfx90a" }],
      toolchain: { hipcc: { version: "6.2.0" } },
    });
    expect(plan(m, { features: { gpu: true } }).cmakeOptions).toMatchObject({
      GMX_GPU: "HIP",
      GMX_HIP_TARGET_ARCH: "gfx90a",
    });
  });

  it("names the executable and variant for MPI and double precision", () => {
    const p = plan(machine(), { features: { mpi: true, double: true } });
    expect(p.binary).toBe("gmx_mpi_d");
    expect(p.cmakeOptions).toMatchObject({ GMX_MPI: "ON", GMX_DOUBLE: "ON" });
    expect(p.installPrefix).toMatch(/2026\.4-cpu-mpi-double$/);
  });

  it("builds with the computed number of jobs and marks the step as heavy", () => {
    const p = plan(machine({ cpu: { physicalCores: 8 } }));
    const build = p.steps.find((s) => s.id === "build");
    expect(build?.args).toEqual(expect.arrayContaining(["-j", "8"]));
    expect(build?.heavy).toBe(true);
  });

  it("without regression tests there is no test step and no test download", () => {
    const p = plan(machine(), { features: { regressionTests: false } });
    expect(p.steps.some((s) => s.id === "test")).toBe(false);
    expect(p.cmakeOptions.REGRESSIONTEST_DOWNLOAD).toBe("OFF");
  });

  it("creates the private environment when the system compiler is old and runs cmake inside it", () => {
    const p = plan(machine({ toolchain: { gcc: { version: "9.4.0" } } }));
    expect(p.steps.slice(0, 2).map((s) => s.id)).toEqual(["bootstrap", "toolchain"]);
    const configure = p.steps.find((s) => s.id === "configure");
    expect(configure?.command).toMatch(/micromamba$/);
    expect(configure?.args?.slice(0, 3)).toEqual(["run", "-p", "/home/ana/.gromacs-wizard/env"]);
  });

  it("on macOS without OpenMP, the private environment includes llvm-openmp", () => {
    const m = machine({
      os: { platform: "macos", arch: "arm64" },
      toolchain: { gcc: undefined, clang: { version: "17.0.0", apple: true }, openmp: false },
    });
    const tc = plan(m).steps.find((s) => s.id === "toolchain");
    expect(tc?.args).toContain("llvm-openmp");
  });

  it("checks the published md5 of the 2026.4 tarball", () => {
    expect(plan(machine()).steps.find((s) => s.id === "verify")?.md5).toBe("fbe7d5071dee17e3f448502b1fd30d55");
  });

  it("applies advanced overrides last", () => {
    expect(plan(machine(), { overrides: { GMX_SIMD: "AVX2_256" } }).cmakeOptions.GMX_SIMD).toBe("AVX2_256");
  });

  it("suggests AVX2_256 on a Xeon with a single AVX-512 unit", () => {
    const m = machine({ cpu: { model: "Intel(R) Xeon(R) Silver 4314 CPU @ 2.40GHz", vendor: "intel" } });
    const p = plan(m);
    expect(p.cmakeOptions.GMX_SIMD).toBe("AVX2_256");
    expect(p.warnings.join(" ")).toMatch(/AVX-512/);
  });

  it("does not build features that are unavailable on this machine, and says why", () => {
    // The UI never offers them, but the CLI (--enable) and AI proposals can still ask for them.
    const p = plan(machine(), { features: { plumed: true, gmxapi: true } });
    expect(p.cmakeOptions).toMatchObject({ GMX_USE_PLUMED: "OFF", GMX_PYTHON_PACKAGE: "OFF" });
    expect(p.warnings.join(" ")).toMatch(/PLUMED is not available/);
    expect(p.warnings.join(" ")).toMatch(/gmxapi\) is not available/);
  });

  it("explains how to activate it in a new terminal", () => {
    expect(plan(machine()).activation).toBe("source /home/ana/gromacs/2026.4-cpu/bin/GMXRC");
  });

  it("always produces non-empty arguments and valid CMake option names", () => {
    const feature = fc.record({
      gpu: fc.boolean(),
      mpi: fc.boolean(),
      double: fc.boolean(),
      plumed: fc.boolean(),
      regressionTests: fc.boolean(),
      colvars: fc.boolean(),
    });
    fc.assert(
      fc.property(feature, fc.constantFrom(machine(), rtx), (features, m) => {
        const p = plan(m, { features });
        const argsOk = p.steps.every((s) => (s.args ?? []).every((a) => typeof a === "string" && a.length > 0));
        const keysOk = Object.keys(p.cmakeOptions).every((k) => VALID_CMAKE_NAME.test(k));
        return argsOk && keysOk;
      }),
    );
  });
});

describe("decide (binaries)", () => {
  it("conda-forge: creates the environment with the CUDA variant when there is an NVIDIA GPU", () => {
    const m = machine({ gpus: [{ vendor: "nvidia", model: "RTX 3080", computeCapability: "8.6" }] });
    const p = plan(m, { method: "conda", features: { gpu: true } });
    expect(p.steps.map((s) => s.id)).toEqual(["bootstrap", "install", "smoke"]);
    expect(p.steps.find((s) => s.id === "install")?.args).toEqual(expect.arrayContaining(["gromacs=*=nompi_cuda*"]));
  });

  it("Homebrew: installs with brew and uses gmx from PATH", () => {
    const m = machine({ os: { platform: "macos", arch: "arm64" }, packageManagers: { brew: true } });
    const p = plan(m, { method: "brew" });
    expect(p.steps.find((s) => s.id === "install")).toMatchObject({
      command: "brew",
      args: ["install", "gromacs"],
    });
    expect(p.binary).toBe("gmx");
  });

  it("warns when chosen features are not in the ready-made package", () => {
    const m = machine({ toolchain: { hdf5: { version: "1.14.3" }, hwloc: { version: "2.10.0" } } });
    const p = plan(m, { method: "conda", features: { hwloc: true, h5md: true } });
    expect(p.warnings.join(" ")).toMatch(/h5md.*hwloc|hwloc.*h5md/);
  });

  it("always sends app-controlled options explicitly, so turning a feature off on a retry takes effect", () => {
    const p = plan(machine(), {
      features: {
        mpi: false,
        double: false,
        h5md: false,
        hwloc: false,
        gmxapi: false,
        plumed: false,
        regressionTests: false,
      },
    });
    expect(p.cmakeOptions).toMatchObject({
      GMX_MPI: "OFF",
      GMX_DOUBLE: "OFF",
      GMX_USE_HDF5: "OFF",
      GMX_HWLOC: "OFF",
      GMX_PYTHON_PACKAGE: "OFF",
      GMX_USE_PLUMED: "OFF",
      REGRESSIONTEST_DOWNLOAD: "OFF",
    });
  });

  it("configures with a fresh CMake cache, so an option removed between attempts does not stick", () => {
    const configure = plan(machine()).steps.find((s) => s.id === "configure");
    expect(configure?.args).toContain("--fresh");
  });

  it("ignores MPI, double precision and GPU passed as overrides, so the executable name always matches the build", () => {
    const p = plan(machine(), { overrides: { GMX_DOUBLE: "ON", GMX_MPI: "ON", GMX_GPU: "CUDA" } });
    expect(p.cmakeOptions).toMatchObject({ GMX_DOUBLE: "OFF", GMX_MPI: "OFF", GMX_GPU: "OFF" });
    expect(p.binary).toBe("gmx");
  });
});
