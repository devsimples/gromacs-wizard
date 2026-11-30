# 0001. Electron and TypeScript desktop app, with an engine shared by the UI and a CLI

- Status: Accepted
- Date: 2026-11-30
- Related: ADR 0003, ADR 0013

## Context

The product is a "Next → Next → Finish" installer that must run on macOS, Linux and Windows (through WSL2), call system commands, stream logs and show a friendly UI.
The same logic is also useful without a window: for tests, for remote support and for users who prefer a terminal.

## Decision

- The desktop app uses Electron, TypeScript, React and electron-vite.
- Everything with behavior lives in `src/core` and does not import Electron: probe, rules, runner, assistant and orchestration.
- The Electron main process and the CLI (`src/cli`) are thin layers over `src/core`.
- The renderer only talks to the main process through the typed IPC contract in `src/shared/api.ts`, exposed by a sandboxed preload. The renderer has no Node access.
- Windows use `contextIsolation`, `sandbox` and a strict Content Security Policy; external links open only for an allowlist of HTTPS hosts.

## Alternatives considered

- **Tauri.** Smaller binaries, but the system integration and the Claude Code adapter are Node code; Tauri would need a separate Node sidecar.
- **Web app.** Cannot inspect the machine or run builds locally.
- **CLI only.** Fails the main goal: users who are not system administrators.

## Consequences

- The installer bundle is large, as with any Electron app.
- The core can be tested without Electron, and the CLI was used for the first real end-to-end build.
- The rules engine can be reused by other tools, for example to prepare container images.
