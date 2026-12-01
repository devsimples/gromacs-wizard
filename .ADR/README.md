# Architecture Decision Records — gromacs-wizard

Each file records one architecture decision: the context, what was decided, the alternatives that were rejected and the consequences.
An accepted ADR is not edited to change the decision. To change it, write a new ADR that supersedes it and mark the old one as superseded.

## Index

| ADR | Title | Status |
| --- | --- | --- |
| [0001](0001-electron-typescript-with-shared-core.md) | Electron and TypeScript desktop app, with an engine shared by the UI and a CLI | Accepted |
| [0002](0002-english-only-application.md) | The application, CLI and README are in English | Accepted |
| [0003](0003-local-claude-code-instead-of-api-key.md) | The assistant uses the user's local Claude Code, never an API key | Accepted |
| [0004](0004-isolated-claude-session.md) | Each question runs in an isolated, tool-less Claude Code session with a structured answer | Accepted |
| [0005](0005-ai-advises-rules-decide.md) | The AI advises; a deterministic rules engine decides; the user approves | Accepted |
| [0006](0006-user-space-install-private-toolchain.md) | Install in user space, with a private conda-forge toolchain when needed | Accepted |
| [0007](0007-protect-the-machine-during-builds.md) | Protect the machine during builds: memory-bounded jobs, low priority, watchdog, resumable steps | Accepted |
| [0008](0008-download-integrity.md) | Download integrity: official HTTPS sources plus the published md5 | Accepted |
| [0009](0009-windows-through-wsl2.md) | Windows is supported only through WSL2 | Accepted |
| [0010](0010-requirements-per-version.md) | Minimum requirements come from each version's sources, not from constants | Accepted |
| [0011](0011-name-md-simples-powered-by-devsimples.md) | The product is called MD Simples, powered by DevSimples | Superseded by 0015 |
| [0012](0012-standalone-open-source-project.md) | gromacs-wizard is a standalone open-source project under Apache-2.0 | Accepted |
| [0013](0013-testing-strategy.md) | Testing: real command outputs, fakes only at boundaries, a real end-to-end build, an automated UI tour | Accepted |
| [0014](0014-code-quality-gates.md) | Code quality gates: Biome, knip, a coverage floor and renderer component tests | Accepted |
| [0015](0015-name-gromacs-wizard.md) | The product is called gromacs-wizard, with no "Powered by" credit | Accepted |

## Template

```markdown
# NNNN. Short title as a statement

- Status: Proposed | Accepted | Superseded by NNNN | Rejected
- Date: YYYY-MM-DD
- Related: ADR NNNN

## Context
## Decision
## Alternatives considered
## Consequences
```
