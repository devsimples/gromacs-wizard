# 0006. Install in user space, with a private conda-forge toolchain when needed

- Status: Accepted
- Date: 2026-11-30
- Related: ADR 0007

## Context

Typical blockers when building GROMACS: an old compiler, a missing or old CMake (3.28+ is required), and Apple Clang without OpenMP, which stops the configuration on macOS. Fixing these system-wide needs an administrator and can break other software.

## Decision

- GROMACS installs into `~/gromacs/<version>-<variant>`. Working files go to `~/.gromacs-wizard/`. Nothing needs `sudo`.
- When the system toolchain is not good enough, the installer downloads `micromamba` into `~/.gromacs-wizard/bin` and creates a private environment from conda-forge with `cmake`, `make`, `perl`, the C/C++ compilers and, on macOS, `llvm-openmp`, plus `openmpi` when MPI is chosen. Configure, build, test and install run inside it with `micromamba run`.
- With CUDA, the system compiler is kept if it is good enough, because `nvcc` needs a compatible host compiler.
- Three install methods, recommended by rules: build from source (default for capable machines and GPUs), conda-forge package, or Homebrew on macOS. Features that packages do not offer trigger a warning.
- Variants get their own prefix and executable name (`gmx`, `gmx_mpi`, `gmx_d`), so they never overwrite each other or an existing GROMACS.

## Alternatives considered

- **Install compilers with the system package manager.** Needs `sudo` and differs per distribution.
- **Containers (Docker, NGC).** Heavier for students, and GPU passthrough adds its own setup. Listed as future work.
- **Spack.** Powerful but slow and complex for a first install.

## Consequences

- Verified on macOS (Apple M2 Pro): the private environment with Clang 21 and llvm-openmp built GROMACS 2026.4 with OpenMP and passed 104/104 tests. The working folder used 2.0 GB.
- The private environment adds a download of a few hundred MB on the first source build.
- Verified on 2026-11-30: conda-forge publishes up to 2026.3, with CUDA builds only for linux-64; Homebrew publishes 2026.4 for Apple Silicon and Linux.
