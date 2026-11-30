import type { VersionRequirements } from "./types.js";

/**
 * Minimums the install guide states in prose (they are not CMake variables).
 * Fonte: docs/install-guide/index.rst da tag v2026.4.
 */
const PROSE_MINIMUMS = { rocm: "5.2", oneapi: "2024.0" } as const;

/** Requirements read from tag v2026.4 of the official repository (gitlab.com/gromacs/gromacs). */
const REQ_2026: Omit<VersionRequirements, "version"> = {
  cmake: "3.28",
  gcc: "11",
  clang: "14",
  cuda: "12.1",
  cudaComputeCapability: "5.0",
  opencl: "1.2",
  hdf5: "1.10.7",
  ...PROSE_MINIMUMS,
};

/** Table used before the download. After the download, what `parseRequirements` reads wins. */
const KNOWN: Record<string, Omit<VersionRequirements, "version">> = {
  "2026": REQ_2026,
};

export function requirementsFor(version: string): VersionRequirements {
  const major = version.split(".")[0] ?? version;
  const known = KNOWN[major] ?? REQ_2026;
  return { version, ...known };
}

export interface CMakeSources {
  cmakeLists: string;
  openclModule?: string;
  hdf5Module?: string;
}

/** Reads the minimums straight from the CMake files of the downloaded version. */
export function parseRequirements(version: string, src: CMakeSources): VersionRequirements {
  const fallback = requirementsFor(version);
  const setVar = (text: string | undefined, name: string) =>
    text?.match(new RegExp(`set\\(${name}\\s+"?([0-9.]+)"?\\)`))?.[1];

  const openclMajor = setVar(src.openclModule, "REQUIRED_OPENCL_MIN_VERSION_MAJOR");
  const openclMinor = setVar(src.openclModule, "REQUIRED_OPENCL_MIN_VERSION_MINOR");

  return {
    version,
    cmake:
      src.cmakeLists.match(/cmake_minimum_required\(VERSION\s+([0-9.]+)/)?.[1] ?? fallback.cmake,
    gcc: setVar(src.cmakeLists, "GMX_GCC_MINIMUM_REQUIRED_VERSION") ?? fallback.gcc,
    clang: setVar(src.cmakeLists, "GMX_CLANG_MINIMUM_REQUIRED_VERSION") ?? fallback.clang,
    cuda: setVar(src.cmakeLists, "GMX_CUDA_MINIMUM_REQUIRED_VERSION") ?? fallback.cuda,
    cudaComputeCapability:
      setVar(src.cmakeLists, "GMX_CUDA_MINIMUM_REQUIRED_COMPUTE_CAPABILITY") ??
      fallback.cudaComputeCapability,
    opencl: openclMajor && openclMinor ? `${openclMajor}.${openclMinor}` : fallback.opencl,
    hdf5: setVar(src.hdf5Module, "GMX_HDF5_MINIMUM_REQUIRED_VERSION") ?? fallback.hdf5,
    rocm: fallback.rocm,
    oneapi: fallback.oneapi,
  };
}
