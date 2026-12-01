# 0003. The assistant uses the user's local Claude Code, never an API key

- Status: Accepted
- Date: 2026-11-30
- Related: ADR 0004, ADR 0005

## Context

The installer runs on the user's own machine. Many of its users already have Claude Code installed and logged in, with a subscription or an API account.
The first implementation asked for an Anthropic API key (BYOK) and called the API with the TypeScript SDK. The author rejected that: the app must use the local Claude and must not ask for a token.

Other desktop tools already use the user's installed Claude Code, for example by running `claude -p` headless with `stream-json`, or through the Agent SDK pointed at the installed CLI (`pathToClaudeCodeExecutable`), as the Orca IDE does.

The Agent SDK documentation says: *"Unless previously approved, Anthropic does not allow third party developers to offer claude.ai login or rate limits for their products, including agents built on the Claude Agent SDK."*
gromacs-wizard does not offer a login, handle credentials or ship Claude Code. It runs the `claude` program the user installed and logged in to themselves. Whether that pattern falls under the sentence above is not settled.

## Decision

- The assistant runs the user's `claude` CLI headless: `claude -p --input-format stream-json --output-format stream-json`.
- The executable is found through the user's login-shell `PATH` (GUI apps get a minimal `PATH`), then in the usual install locations. The minimum version is 2.1.259, the first with every flag used.
- The conversation is one Claude Code session: the first question uses `--session-id <uuid>`, the next ones use `--resume <uuid>`. "New conversation" starts a new UUID.
- No API key is asked for, stored or read. The `@anthropic-ai/sdk` dependency was removed.
- If Claude Code is missing, too old or not logged in, the assistant shows why and how to fix it. The installer keeps working without AI.
- Claude Code runs in a folder owned by the installer (`<userData>/assistant` in the app, `~/.gromacs-wizard/assistant` in the CLI), so no project `CLAUDE.md` is loaded.
- **Before a public release,** confirm with Anthropic that an open-source tool may run the user's own Claude Code this way.

## Alternatives considered

- **API key (BYOK) with the TypeScript SDK.** Implemented first and verified against a local fake API. Rejected by the author: users should not have to create, paste or manage a key.
- **Agent SDK pointed at the installed CLI.** Gives `canUseTool` callbacks and in-process tools. Not needed here: the assistant has no tools at all (ADR 0004), and the plain CLI keeps the dependency list empty.
- **Our own proxy with a company key.** Costs money per user and needs a backend, billing and abuse limits.

## Consequences

- No credentials ever touch the installer. Usage counts against the user's own Claude account.
- The installer depends on the `stream-json` format of Claude Code. The parser ignores unknown events, and the version is checked at startup.
- Users without Claude Code get no assistant until they install it.
- The policy question above is an open risk until Anthropic confirms.
- Verified on 2026-11-30 with Claude Code 2.1.332: structured output, fixed session ID and `--resume` with context all worked, and a real question through `gromacs-wizard ask` was answered correctly.
