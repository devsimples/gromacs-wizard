# 0005. The AI advises; a deterministic rules engine decides; the user approves

- Status: Accepted
- Date: 2026-11-30
- Related: ADR 0004

## Context

A wrong CMake option can produce a GROMACS that does not run or runs slowly. AI output can be wrong.

## Decision

- `decide(report, choices, requirements, paths)` in `src/core/rules/plan.ts` is a pure function that builds the whole plan. It has unit tests for each rule.
- The AI can only propose a structured patch: features on/off, CMake overrides, build jobs, install method.
- Every patch goes through `validatePatch`, an allowlist of CMake options, each with a regular expression for its accepted values. Free-form flags, paths and shell characters are refused. A rejected proposal never reaches the user as an option; the user only sees that it was discarded and why.
- An accepted proposal shows as a card. Applying it sends the user back to the Summary screen, where the plan is rebuilt by the rules engine and must be reviewed again.
- Nothing runs until the user ticks *I have reviewed the plan* on the Summary screen, which also shows every exact command.

## Alternatives considered

- **Let the AI write the CMake command line.** Faster to build, impossible to validate.
- **Let the AI run the installation (agent with shell).** Rejected for safety and predictability (ADR 0004).

## Consequences

- The installer works fully without AI.
- Supporting a new CMake option means adding it to the allowlist with a test.
