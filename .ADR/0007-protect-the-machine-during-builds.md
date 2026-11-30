# 0007. Protect the machine during builds: memory-bounded jobs, low priority, watchdog, resumable steps

- Status: Accepted
- Date: 2026-11-30
- Related: ADR 0006

## Context

The most common way a GROMACS build freezes a laptop is running out of memory with too many parallel compile jobs. Builds also take long enough to be interrupted.

## Decision

- **Jobs bounded by memory:** `jobs = max(1, min(physical cores, floor(available RAM / RAM per job)))`, with 1.5 GB per job for CPU builds and 3 GB for CUDA/HIP/SYCL. A property test checks the bound.
- **Available memory is measured properly:** `MemAvailable` on Linux, free + inactive + speculative pages from `vm_stat` on macOS. `os.freemem()` badly underestimates on macOS.
- **Low priority:** heavy steps run under `nice -n 10`.
- **Watchdog:** during heavy steps, available memory is sampled. Below 1 GB the whole process group gets `SIGSTOP`; above 2 GB it gets `SIGCONT` (hysteresis). The UI shows a banner. Tested with real processes.
- **Process groups:** commands start as group leaders, so pause and cancel reach `make` and the compilers.
- **Resumable:** completed steps are recorded per plan. Running the same plan again skips them. Downloads go to a `.part` file first.
- **Pre-checks:** disk, memory, battery and network are checked before anything starts.

## Alternatives considered

- **Use all cores, as `make -j` users often do.** The cause of most freezes.
- **cgroups or job objects.** Platform-specific and often need privileges.

## Consequences

- Builds can be slower than an all-cores build on machines with little RAM. The user can raise the job count under *Advanced*.
- The RAM-per-job and disk numbers are conservative estimates. The only measurement so far is the macOS CPU build.
- On Windows the host watchdog cannot reach WSL processes; only `nice` inside WSL applies (ADR 0009).
