import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseRequirements, requirementsFor } from "./requirements.js";

const fx = (p: string) => readFileSync(`fixtures/gromacs-2026.4/${p}`, "utf8");

describe("parseRequirements", () => {
  it("reads the minimums from the GROMACS 2026.4 CMakeLists.txt and cmake modules", () => {
    const req = parseRequirements("2026.4", {
      cmakeLists: fx("CMakeLists.txt"),
      openclModule: fx("cmake/gmxManageOpenCL.cmake"),
      hdf5Module: fx("cmake/gmxManageHDF5.cmake"),
    });
    expect(req).toMatchObject({
      version: "2026.4",
      cmake: "3.28",
      gcc: "11",
      clang: "14",
      cuda: "12.1",
      cudaComputeCapability: "5.0",
      opencl: "1.2",
      hdf5: "1.10.7",
    });
  });
});

describe("requirementsFor", () => {
  it("uses the built-in table for known versions before the download", () => {
    expect(requirementsFor("2026.4").cmake).toBe("3.28");
  });
});

describe("parseRequirements with values that differ from the table", () => {
  it("prefers what the file says over the built-in value", () => {
    const cmakeLists = fx("CMakeLists.txt")
      .replace("cmake_minimum_required(VERSION 3.28)", "cmake_minimum_required(VERSION 3.30)")
      .replace("GMX_GCC_MINIMUM_REQUIRED_VERSION 11", "GMX_GCC_MINIMUM_REQUIRED_VERSION 13")
      .replace("GMX_CUDA_MINIMUM_REQUIRED_VERSION 12.1", "GMX_CUDA_MINIMUM_REQUIRED_VERSION 12.6");
    const req = parseRequirements("2028.0", { cmakeLists });
    expect([req.cmake, req.gcc, req.cuda]).toEqual(["3.30", "13", "12.6"]);
  });
});
