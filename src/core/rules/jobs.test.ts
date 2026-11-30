import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { buildJobs, ramPerJob } from "./jobs.js";
import { machine, GiB } from "../testing.js";

describe("buildJobs", () => {
  it("never exceeds physical cores or available RAM, and is never below 1", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 256 }),
        fc.integer({ min: 0, max: 512 * 1024 }),
        fc.constantFrom(undefined, "CUDA", "HIP", "SYCL", "OpenCL"),
        (cores, freeMiB, backend) => {
          const m = machine({ cpu: { physicalCores: cores }, memory: { freeBytes: freeMiB * 1024 ** 2 } });
          const j = buildJobs(m, backend as never);
          const perJob = ramPerJob(backend as never);
          return j >= 1 && j <= cores && (j === 1 || j * perJob <= m.memory.freeBytes);
        },
      ),
    );
  });

  it("reserves more RAM per job for CUDA builds", () => {
    const m = machine({ cpu: { physicalCores: 16 }, memory: { freeBytes: 12 * GiB } });
    expect(buildJobs(m, "CUDA")).toBeLessThan(buildJobs(m, undefined));
  });
});
