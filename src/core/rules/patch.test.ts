import { describe, expect, it } from "vitest";
import { validatePatch } from "./patch.js";
import { machine } from "../testing.js";

const m = machine({ cpu: { physicalCores: 8 } });

describe("validatePatch", () => {
  it("accepts an allowed GMX_SIMD value", () => {
    expect(validatePatch({ overrides: { GMX_SIMD: "AVX2_256" } }, m)).toMatchObject({ ok: true });
  });

  it("refuses options outside the allowlist", () => {
    const r = validatePatch({ overrides: { CMAKE_CXX_FLAGS: "-O0" } }, m);
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toMatch(/CMAKE_CXX_FLAGS/);
  });

  it("refuses values with shell characters", () => {
    expect(validatePatch({ overrides: { CMAKE_CUDA_ARCHITECTURES: "86;$(rm -rf ~)" } }, m).ok).toBe(false);
  });

  it("refuses more jobs than physical cores", () => {
    expect(validatePatch({ jobs: 64 }, m).ok).toBe(false);
  });

  it("accepts toggling known features and refuses unknown ones", () => {
    expect(validatePatch({ features: { mpi: true } }, m).ok).toBe(true);
    expect(validatePatch({ features: { telemetry: true } as never }, m).ok).toBe(false);
  });
});
