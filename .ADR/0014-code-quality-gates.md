# 0014. Code quality gates: Biome, knip, a coverage floor and renderer component tests

- Status: Accepted
- Date: 2026-11-30
- Related: ADR 0001, ADR 0013

## Context

The project had a type check and unit tests for the core, but no linter or formatter, nothing that found unused code, and no tests for the React screens, the wizard orchestration, Claude Code detection, the host probe or the CLI (about 47% of lines covered). The project uses TypeScript 7, which `typescript-eslint` does not support (its peer range ends before 6.1).

## Decision

- **Biome for lint, format and import order** (`biome.json`), with the recommended rules plus `noFloatingPromises`, `noMisusedPromises` and the unused imports, variables and parameters rules. It does not depend on the TypeScript compiler API, so it works with TypeScript 7. Intentional exceptions are written in the code as `biome-ignore` comments with a reason.
- **knip** reports unused files, exports and dependencies. Exports used inside their own file are allowed.
- **Coverage floor.** `npm run test:coverage` fails below the thresholds in `vitest.config.ts`. The floor is raised as coverage grows and is never lowered to let a change pass. Electron glue (`src/main`, `src/preload`, the React root) is excluded: the UI tour covers it. The CLI is excluded from the number because it runs in a child process, which V8 coverage does not follow; `src/cli/cli.test.ts` still tests it.
- **Renderer component tests.** Testing Library with jsdom drives the real `App` the way a user does. The only fake is `window.api` (`src/renderer/test/fake-api.ts`), the preload bridge, and it answers with the real rules engine.
- **Same rule as ADR 0013 for the new tests:** fakes only at boundaries. Claude Code detection runs a stand-in login shell and `claude`; WSL is reached through a stand-in `wsl.exe`; the CLI runs as a real process against the real machine check.
- **Tests added for existing code are mutation-checked:** the code is broken on purpose and at least one test must fail.
- **CI** runs `biome ci` and knip in a separate job, and the tests with coverage on Linux and macOS.

## Alternatives considered

- **ESLint with typescript-eslint.** The usual choice, and has type-aware rules, but does not support TypeScript 7.
- **Prettier for formatting.** Would need a second tool next to the linter, for no gain over Biome's formatter.
- **No coverage floor.** Simpler, but coverage can then drop without anyone noticing.

## Consequences

- `npm run verify` runs the type check, Biome, knip and the tests with coverage, the same gates as CI.
- 232 tests; about 91% of lines covered (89% statements, 77% branches).
- Writing the renderer tests found a bug: when the machine check failed, the app ran it again in an endless loop. It now waits for "Try again".
- Code formatting is applied by Biome, not by hand: `npm run check:fix`.
