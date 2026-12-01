<p align="center">
  <img src="assets/logo.png" alt="gromacs-wizard" width="120">
</p>

<h1 align="center">gromacs-wizard</h1>

<p align="center">
  Visual, step-by-step installer that checks your machine, builds GROMACS for it, and verifies the build with the official tests.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/license-Apache%202.0-8143ec"></a>
  <img alt="Platforms: macOS, Linux, Windows" src="https://img.shields.io/badge/platforms-macOS%20%7C%20Linux%20%7C%20Windows-121721">
  <img alt="Status: Alpha" src="https://img.shields.io/badge/status-alpha-de9d16">
</p>

---

Installing [GROMACS](https://www.gromacs.org/) well is a project of its own. You pick a SIMD level, a GPU backend, MPI or thread-MPI, single or double precision, then fight CMake, compilers and missing libraries, and you rarely know whether the result is the fastest build your hardware can run.

gromacs-wizard does that work for you, in a desktop window. It inspects the computer, recommends the right options, shows the exact plan, and then downloads, builds, tests and installs GROMACS in your home folder.

- **Checks before it asks.** CPU, SIMD, GPU, memory, disk and compilers are inspected first; each item is green, yellow or red.
- **Defaults tuned for your machine.** Features that do not fit your hardware are turned off and explain why.
- **Nothing runs unseen.** The plan lists every exact command, and nothing starts until you tick *I have reviewed the plan*.
- **No administrator password.** Everything goes into your home folder, with a private toolchain when one is missing.
- **Tested before it says done.** Source builds run the official GROMACS regression tests by default.
- **Optional AI help on your own Claude Code.** No API key, and the assistant cannot run anything on your machine.
- **Same engine on the command line.** Probe, plan, install and ask without opening the window.

> [!NOTE]
> gromacs-wizard is in alpha. A full source build has been verified on macOS (Apple Silicon). Linux, Windows (WSL2) and GPU builds are implemented but not yet verified on real hardware; see [Status](#status).

![gromacs-wizard: plan summary with the assistant panel](docs/screenshots/07-assistant.png)

## How it works

```mermaid
flowchart LR
  P[Probe<br/>CPU, GPU, memory,<br/>disk, compilers] --> R[Rules engine<br/>checks, features,<br/>method, plan]
  R --> U[Review<br/>plan and exact<br/>commands]
  U --> X[Runner<br/>download, md5,<br/>build, install]
  X --> T[Tests<br/>official GROMACS<br/>regression tests]
  A[Assistant<br/>your local Claude Code] -. suggestions .-> R
```

1. **Probe.** Reads the machine without changing anything.
2. **Plan.** Deterministic rules turn what was found, plus your choices, into a plan. Assistant suggestions go through the same allowlist.
3. **Install.** Commands run without a shell, at low priority, pausing when memory runs low.
4. **Test.** The official regression tests (on by default for source builds) confirm the build before the installer reports success.

## Requirements

- macOS, Linux or Windows. On Windows, GROMACS is installed inside WSL2 (the installer checks for it and shows how to enable it). So far a full build has been verified on macOS (Apple Silicon); see [Status](#status).
- [Node.js](https://nodejs.org/) 22 or newer.
- About 6 GB of free disk space (12 GB for GPU builds) and an internet connection.
- Optional: [Claude Code](https://claude.com/code), installed and logged in, for the AI assistant.

## Quick start

```bash
git clone https://github.com/devsimples/gromacs-wizard.git
cd gromacs-wizard
npm install
npm run dev
```

The installer window opens. Here is what you will see.

### 1. Welcome

Turn on the optional AI assistant. If Claude Code is installed and logged in, the installer finds it; no API key is needed.

![Welcome screen with the AI assistant turned on](docs/screenshots/01-welcome.png)

### 2. Machine check

After accepting the licenses, the installer inspects your computer. Every item is green, yellow (works, with a suggested fix) or red (blocks until fixed).

![Machine check](docs/screenshots/02-machine-check.png)

### 3. Features

GPU, MPI, double precision, Colvars and more. Defaults are tuned for your machine, and unavailable features explain why (PLUMED and the gmxapi Python package are listed but not automated yet).

![Features](docs/screenshots/03-features.png)

### 4. Method

Build from source (fastest GROMACS) or a ready-made package (fastest install), with the reason for the recommendation, the version and the installation folder.

![Install method](docs/screenshots/04-method.png)

### 5. Summary

The plan in plain words. Nothing runs before you tick *I have reviewed the plan*.

![Plan summary](docs/screenshots/05-summary.png)

The *Commands* tab shows every exact command that will run.

![Exact commands](docs/screenshots/06-commands.png)

### 6. Ask the assistant (optional)

Ask about any screen. The answer comes from your own Claude Code, based on your machine, your plan and the official GROMACS install guide.

![Assistant answering through the local Claude Code](docs/screenshots/07-assistant.png)

### 7. Installation

Progress per step, with a live log. Builds run at low priority and pause if memory runs low. You can cancel and continue later.

![Installation in progress](docs/screenshots/08-installing.png)

### 8. Tests

The official GROMACS regression tests run at the end. If something fails, the installer shows the error, offers a diagnosis and copies a report for the forum.

![Tests passed](docs/screenshots/09-tests.png)

### 9. Done

How to start GROMACS in a new terminal, with an option to add it to your shell profile.

![Done](docs/screenshots/10-done.png)

## Command line

The same engine works without the window:

```bash
npm run cli -- probe                    # check the machine
npm run cli -- plan --method source     # show the plan and commands; nothing runs
npm run cli -- install                  # run the plan (asks for confirmation)
npm run cli -- ask "Do I need MPI?"     # ask the assistant through your Claude Code
npm run cli -- --help                   # every option
```

## The AI assistant

The assistant is optional. The installer works completely without it.

- **It uses your own Claude Code.** If the `claude` command is installed and logged in on your computer, the installer finds it and uses it. No API key is requested or stored. Usage counts against your Claude account. To install Claude Code, see [claude.com/code](https://claude.com/code).
- **It cannot do anything on your machine.** Each question runs Claude Code headless with every built-in tool turned off, no MCP servers, no hooks and no slash commands. Claude can only answer in a fixed JSON format.
- **Suggestions go through the rules engine.** When Claude suggests a change (for example `GMX_SIMD=AVX2_256`), the installer checks it against an allowlist. You see it as a card and decide whether to apply it.
- **Personal data is removed first.** Your user name, computer name, home folder paths and API keys are stripped from everything sent.

Details and the reasons behind these choices: [.ADR/0003](.ADR/0003-local-claude-code-instead-of-api-key.md) and [.ADR/0004](.ADR/0004-isolated-claude-session.md).

## Where things go

| What | Where |
|---|---|
| GROMACS | `~/gromacs/<version>-<variant>` (for example `~/gromacs/2026.4-cuda`) |
| Downloads, builds, logs, private toolchain | `~/.gromacs-wizard/` |
| Homebrew installs | wherever Homebrew installs packages |

On Windows, everything happens inside WSL2.

To use GROMACS in a new terminal after a source build:

```bash
source ~/gromacs/2026.4-cpu/bin/GMXRC
gmx --version
```

## How it keeps your machine safe

- **No administrator password.** Everything goes into your home folder.
- **Private toolchain.** A missing compiler, CMake or OpenMP is installed into a private conda-forge environment, not your system.
- **No freezing.** Build jobs are limited by free memory, run at low priority, and pause when memory runs low.
- **Integrity checks.** Downloads come only from official servers over HTTPS, and the source tarball is checked against the published md5.
- **Plain execution.** Commands run without a shell, and the plan shows each one before anything runs.

## Development

```bash
npm test               # unit, integration and UI component tests (Vitest, fast-check, Testing Library)
npm run test:coverage  # the same, failing below the coverage floor; HTML report in coverage/
npm run typecheck      # TypeScript
npm run check          # Biome: lint, formatting and import order (npm run check:fix to apply fixes)
npm run knip           # unused files, exports and dependencies
npm run verify         # all of the above, as CI runs them
npm run ui-smoke       # automated UI tour; screenshots in out/ui-smoke/
npm run dist           # package with electron-builder (.dmg / .exe / AppImage)
```

The UI tour has two optional, slower parts, used to produce the screenshots above:

```bash
npm run build
GW_UI_SMOKE=out/ui-smoke GW_UI_SMOKE_AI=1 npx electron-vite preview        # also asks your Claude Code one question
GW_INSTALL_ROOT=/tmp/gw/gromacs GW_WORK_ROOT=/tmp/gw/work \
  GW_UI_SMOKE=out/ui-smoke GW_UI_SMOKE_INSTALL=1 npx electron-vite preview # also runs a real installation
```

```
src/
  core/             engine, no Electron (shared by the UI and the CLI)
    probe/          machine detection: pure parsers + collector + system access
    rules/          deterministic rules: checks, GPU, features, method, plan, patches
    runner/         execution: shell-free commands, download + md5, memory watchdog, WSL, logs
    ai/             assistant: local Claude Code adapter, context, validated proposals
    wizard.ts       orchestration: probe → plan → install
  cli/              command line
  main/ preload/    Electron main process and preload
  renderer/         React UI (9 screens + assistant panel)
  shared/api.ts     IPC contract
resources/guide/    official GROMACS 2026.4 install guide (context for the assistant)
fixtures/           real GROMACS CMake excerpts and a fake `claude` CLI for tests
.ADR/               architecture decision records
```

## Status

Verified on macOS 26.5 (Apple M2 Pro, 16 GB):
- A real build from source of GROMACS 2026.4 passed 104/104 tests, including the official regression tests.
- The assistant answered through the local Claude Code 2.1.332.

Not yet verified:
- Linux on real hardware.
- NVIDIA, AMD and Intel GPUs.
- Windows with WSL2.
- Full conda and Homebrew runs.
- A signed installer package.


## Licenses

- **This installer:** Apache-2.0, see [LICENSE](LICENSE) and [NOTICE](NOTICE).
- **GROMACS:** LGPL-2.1. It is downloaded from the official site onto your machine and never redistributed by this project.
- **Bundled install guide:** the guide in `resources/guide/` comes from the official GROMACS repository; its license is in `resources/guide/GROMACS-COPYING.txt`.
