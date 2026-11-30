# 0010. Minimum requirements come from each version's sources, not from constants

- Status: Accepted
- Date: 2026-11-30
- Related: ADR 0005

## Context

Minimum versions of CMake, GCC, Clang, CUDA and others change between GROMACS releases. Hard-coding them would make the checks wrong as soon as a new release comes out.

## Decision

- `parseRequirements` reads the minimums from the downloaded `CMakeLists.txt` and CMake modules (`cmake_minimum_required`, `GMX_GCC_MINIMUM_REQUIRED_VERSION`, `GMX_CLANG_MINIMUM_REQUIRED_VERSION`, `GMX_CUDA_MINIMUM_REQUIRED_VERSION`, `GMX_CUDA_MINIMUM_REQUIRED_COMPUTE_CAPABILITY`, OpenCL and HDF5 minimums).
- Before the download, a small built-in table per major version is used. It was read from tag `v2026.4` of the official repository: CMake 3.28, GCC 11, Clang 14, CUDA 12.1, compute capability 5.0, OpenCL 1.2, HDF5 1.10.7. ROCm 5.2 and oneAPI 2024.0 come from the install guide's text.
- The list of versions comes from the official GitLab tags API (stable tags only), with a built-in fallback.
- The assistant gets excerpts of the official install guide bundled with the app (`resources/guide`).

## Alternatives considered

- **Constants in code.** Simple, but silently wrong for the next release.

## Consequences

- Tests use real excerpts of the 2026.4 CMake files (`fixtures/gromacs-2026.4`), plus a test with changed values to prove the parser reads the file rather than the table.
- The bundled guide is for 2026.4; other versions should bundle their own guide.
