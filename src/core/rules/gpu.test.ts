import { describe, expect, it } from "vitest";
import { chooseGpuBackend } from "./gpu.js";
import { requirementsFor } from "../requirements.js";
import { machine } from "../testing.js";

const req = requirementsFor("2026.4");
const rtx = { vendor: "nvidia" as const, model: "RTX 3080", computeCapability: "8.6" };

describe("chooseGpuBackend", () => {
  it("uses CUDA with a supported NVIDIA GPU and a recent enough toolkit", () => {
    const m = machine({ gpus: [rtx], toolchain: { nvcc: { version: "12.4" } } });
    expect(chooseGpuBackend(m, req)).toMatchObject({ backend: "CUDA", gpu: rtx });
  });

  it("does not use an NVIDIA GPU without the CUDA toolkit and explains why", () => {
    const r = chooseGpuBackend(machine({ gpus: [rtx] }), req);
    expect(r.backend).toBeUndefined();
    expect(r.reason).toMatch(/CUDA toolkit/);
  });

  it("refuses an NVIDIA GPU below the minimum compute capability", () => {
    const old = { ...rtx, model: "GTX 690", computeCapability: "3.0" };
    const r = chooseGpuBackend(machine({ gpus: [old], toolchain: { nvcc: { version: "12.4" } } }), req);
    expect(r.backend).toBeUndefined();
    expect(r.reason).toMatch(/5\.0/);
  });

  it("uses HIP with an AMD GPU and ROCm", () => {
    const amd = { vendor: "amd" as const, model: "Instinct MI210", amdArch: "gfx90a" };
    const m = machine({ gpus: [amd], toolchain: { hipcc: { version: "6.2.0" } } });
    expect(chooseGpuBackend(m, req).backend).toBe("HIP");
  });

  it("uses SYCL with an Intel GPU and oneAPI", () => {
    const m = machine({ gpus: [{ vendor: "intel", model: "Arc A770" }], toolchain: { icpx: { version: "2025.0" } } });
    expect(chooseGpuBackend(m, req).backend).toBe("SYCL");
  });

  it("uses OpenCL on the Apple GPU, with a deprecation warning", () => {
    const m = machine({ os: { platform: "macos", arch: "arm64" }, gpus: [{ vendor: "apple", model: "Apple M2 Pro" }] });
    const r = chooseGpuBackend(m, req);
    expect(r.backend).toBe("OpenCL");
    expect(r.warning).toMatch(/deprecated/);
  });

  it("prefers NVIDIA when GPUs from several vendors are present", () => {
    const m = machine({
      gpus: [{ vendor: "intel", model: "Iris Xe" }, rtx],
      toolchain: { nvcc: { version: "12.4" }, icpx: { version: "2025.0" } },
    });
    expect(chooseGpuBackend(m, req).backend).toBe("CUDA");
  });

  it("picks no backend without a GPU", () => {
    expect(chooseGpuBackend(machine(), req).backend).toBeUndefined();
  });
});
