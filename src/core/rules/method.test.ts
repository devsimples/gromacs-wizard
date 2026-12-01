import { describe, expect, it } from "vitest";
import { requirementsFor } from "../requirements.js";
import { machine } from "../testing.js";
import { recommendMethod } from "./method.js";

const req = requirementsFor("2026.4");

describe("recommendMethod", () => {
  it("builds from source when a chosen feature is not in the binaries", () => {
    expect(recommendMethod(machine(), { plumed: true }, req).method).toBe("source");
  });

  it("builds from source when a usable GPU exists, to make use of it", () => {
    const m = machine({
      gpus: [{ vendor: "nvidia", model: "RTX 4090", computeCapability: "8.9" }],
      toolchain: { nvcc: { version: "12.6" } },
    });
    expect(recommendMethod(m, {}, req).method).toBe("source");
  });

  it("uses conda-forge with CUDA on Linux x86-64 when there is an NVIDIA GPU but no CUDA toolkit", () => {
    const m = machine({ gpus: [{ vendor: "nvidia", model: "RTX 4090", computeCapability: "8.9" }] });
    const r = recommendMethod(m, {}, req);
    expect(r.method).toBe("conda");
    expect(r.reason).toMatch(/CUDA/);
  });

  it("uses Homebrew on macOS when it is installed and no special feature is chosen", () => {
    const m = machine({
      os: { platform: "macos", arch: "arm64" },
      gpus: [{ vendor: "apple", model: "Apple M2 Pro" }],
      packageManagers: { brew: true },
    });
    expect(recommendMethod(m, { gpu: false }, req).method).toBe("brew");
  });

  it("uses a binary on a modest machine (few cores or little RAM)", () => {
    const m = machine({ cpu: { physicalCores: 2 }, memory: { freeBytes: 3 * 1024 ** 3 } });
    expect(recommendMethod(m, {}, req)).toMatchObject({
      method: "conda",
      reason: expect.stringMatching(/limited resources/),
    });
  });

  it("does not treat a machine with plenty of total RAM as modest, even when little is free right now", () => {
    const m = machine({ cpu: { physicalCores: 10 }, memory: { totalBytes: 16 * 1024 ** 3, freeBytes: 5 * 1024 ** 3 } });
    expect(recommendMethod(m, {}, req).reason).not.toMatch(/limited resources/);
  });
});
