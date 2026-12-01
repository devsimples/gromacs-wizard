import { describe, expect, it } from "vitest";
import { requirementsFor } from "../requirements.js";
import { machine } from "../testing.js";
import { defaultFeatures, featureAvailability } from "./features.js";

const req = requirementsFor("2026.4");
const feat = (m: ReturnType<typeof machine>, id: string) => featureAvailability(m, req).find((f) => f.id === id);

describe("featureAvailability", () => {
  it("disables GPU when there is no backend, with the reason", () => {
    const f = feat(machine(), "gpu");
    expect(f).toMatchObject({ available: false, defaultOn: false });
    expect(f?.reason).toBeTruthy();
  });

  it("turns GPU on by default when there is a backend", () => {
    const m = machine({
      gpus: [{ vendor: "nvidia", model: "RTX 4090", computeCapability: "8.9" }],
      toolchain: { nvcc: { version: "12.6" } },
    });
    expect(feat(m, "gpu")).toMatchObject({ available: true, defaultOn: true });
  });

  it("keeps the Apple GPU (deprecated OpenCL) available but off by default", () => {
    const m = machine({ os: { platform: "macos", arch: "arm64" }, gpus: [{ vendor: "apple", model: "Apple M2 Pro" }] });
    expect(feat(m, "gpu")).toMatchObject({ available: true, defaultOn: false });
  });

  it("makes H5MD unavailable without a recent HDF5", () => {
    expect(feat(machine({ toolchain: { hdf5: { version: "1.10.4" } } }), "h5md")?.available).toBe(false);
  });

  it("turns regression tests on by default", () => {
    expect(feat(machine(), "regressionTests")).toMatchObject({ available: true, defaultOn: true });
  });

  it("keeps double precision available but off", () => {
    expect(feat(machine(), "double")).toMatchObject({ available: true, defaultOn: false });
  });
});

describe("defaultFeatures", () => {
  it("only turns on what is available and on by default", () => {
    const d = defaultFeatures(featureAvailability(machine(), req));
    expect(d).toMatchObject({ gpu: false, regressionTests: true, colvars: true, double: false });
  });
});
