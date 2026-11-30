# 0013. Testing: real command outputs, fakes only at boundaries, a real end-to-end build, an automated UI tour

- Status: Accepted
- Date: 2026-11-30
- Related: ADR 0001, ADR 0003

## Context

An installer touches many systems (CPUs, GPUs, package managers, compilers, Claude Code) that are not available in every test run, and a mistake can waste hours of a user's build.

## Decision

- **Pure functions for behavior.** Parsers, rules, planning, patch validation, log redaction and the WSL transformation are pure and unit-tested with Vitest.
- **Real samples.** Parser tests use real outputs of `nvidia-smi`, `/proc/cpuinfo`, `vm_stat`, `lspci`, `rocminfo`, `system_profiler` and others; requirement tests use real GROMACS 2026.4 CMake excerpts.
- **Properties where the input space is large.** `fast-check` covers job bounds, version ordering, redaction, shell quoting, stream chunking and plan argument validity.
- **Fakes only at system boundaries.** The probe collector takes an injected `exec`. The assistant is tested against `fixtures/fake-claude.mjs`, a stand-in `claude` executable that speaks `stream-json` and records its arguments. The runner is tested with real child processes, a local HTTP server and real `SIGSTOP`/`SIGCONT`.
- **One real end-to-end build** on a developer machine before a release (done on 2026-11-30 on macOS: 104/104 GROMACS tests passed).
- **Automated UI tour** (`npm run ui-smoke`): Electron clicks through screens 1–6, checks the gates (cannot continue without accepting licenses; cannot install without reviewing) and saves screenshots for review.
- **Real assistant check** with `md-simples ask` against the local Claude Code.

## Alternatives considered

- **Mock everything.** Fast, but would not have caught issues found by the real runs, such as the `vm_stat` memory reading or the UI panel overflow.

## Consequences

- 149 tests run in under 2 seconds.
- Linux, GPUs, Windows/WSL and the package paths still need real machines; until then they are covered only by unit tests.
