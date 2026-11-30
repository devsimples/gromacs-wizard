# MD Simples — GROMACS installer

Powered by [DevSimples](https://devsimples.com.br/).

<img src="assets/logo.png" alt="MD Simples mascot" width="160">

MD Simples is a visual, step-by-step installer for [GROMACS](https://www.gromacs.org/). It checks your computer, asks which features you need, shows you the exact plan, and then downloads, builds, tests and installs GROMACS in your home folder. An optional AI assistant explains the choices and helps you read errors, using the Claude Code you already have installed. It never asks for an API key and never runs anything by itself.

## Quick start

You need [Node.js](https://nodejs.org/) 22 or newer.

```bash
git clone https://github.com/devsimples/gromacs-wizard.git
cd gromacs-wizard
npm install
npm run dev
```

The installer window opens. Follow the screens:

1. **Welcome.** Optionally turn on the AI assistant.
2. **Licenses.** Accept the licenses of what will be downloaded.
3. **Machine check.** Every item is green, yellow (works, with a suggested fix) or red (blocks until fixed).
4. **Features.** GPU, MPI, double precision, PLUMED and more. Defaults are tuned for your machine.
5. **Method.** Build from source (fastest GROMACS) or a ready-made package (fastest install), plus the version and the installation folder.
6. **Summary.** The plan in plain words, and the exact commands on the *Commands* tab. Nothing runs before you tick *I have reviewed the plan*.
7. **Installation.** Progress per step, with a live log. You can cancel and continue later.
8. **Tests.** Results of the official regression tests, or a diagnosis if something failed.
9. **Done.** How to start GROMACS in a new terminal, and an optional line added to your shell profile.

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
| Downloads, builds, logs, private toolchain | `~/.mdsimples/` |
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
npm test             # unit and integration tests (Vitest + fast-check)
npm run typecheck    # TypeScript
npm run ui-smoke     # automated UI tour; screenshots in out/ui-smoke/
npm run dist         # package with electron-builder (.dmg / .exe / AppImage)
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
