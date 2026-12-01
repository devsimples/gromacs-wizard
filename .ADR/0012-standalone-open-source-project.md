# 0012. gromacs-wizard is a standalone open-source project under Apache-2.0

- Status: Accepted
- Date: 2026-11-30
- Related: ADR 0001, ADR 0011

## Context

gromacs-wizard installs GROMACS on the user's own computer. It is useful on its own to students, teachers and researchers, and it benefits from outside review and contributions: new platforms, GPUs and GROMACS versions are easier to cover with a community.

## Decision

- The project is open source at https://github.com/devsimples/gromacs-wizard, maintained by DevSimples.
- License: Apache-2.0 (`LICENSE`), with third-party notices in `NOTICE`.
- The project is self-contained: it does not depend on any hosted service of DevSimples, and the optional assistant runs through the user's own Claude Code (ADR 0003).
- Third-party material in the repository keeps its own license: the GROMACS install guide and CMake excerpts are LGPL-2.1 (license text in `resources/guide/GROMACS-COPYING.txt`).
- GROMACS itself is never redistributed; it is downloaded from the official servers on the user's machine.

## Alternatives considered

- **Keep it closed.** Loses outside testing on hardware we do not have (NVIDIA, AMD and Intel GPUs, Windows, many Linux distributions).
- **A copyleft license (GPL).** Would make reuse inside other tools harder. Apache-2.0 is permissive and includes a patent grant.

## Consequences

- Contributions are accepted under Apache-2.0.
- Internal planning documents are kept outside the repository.
