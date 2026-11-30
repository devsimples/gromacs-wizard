# 0009. Windows is supported only through WSL2

- Status: Accepted
- Date: 2026-11-30
- Related: ADR 0007

## Context

The GROMACS install guide notes that `GMX_BUILD_OWN_FFTW` does not work on Windows and that native builds need MSVC and a separately built FFTW. Linux is the best-tested platform.

## Decision

- On Windows, the installer finds a WSL2 distribution (`wsl.exe -l -q`, UTF-16 output) and installs GROMACS inside it.
- The machine check runs inside WSL; the plan is the Linux plan, adapted by `toWslPlan`: commands run with `wsl.exe -d <distro> --exec`, files the app downloads are written through `\\wsl.localhost\<distro>\...`, low priority is applied inside WSL, and the host memory watchdog is off.
- Without WSL2 the check is red, with the command to install it.

## Alternatives considered

- **Native Windows with MSVC.** Fragile and the least tested path upstream.
- **Ask Windows users to use the CLI inside WSL themselves.** Loses the visual installer for the users who need it most.

## Consequences

- Windows users need WSL2, which needs administrator rights once to enable.
- Not yet tested on a real Windows machine; covered only by unit tests of the plan transformation.
