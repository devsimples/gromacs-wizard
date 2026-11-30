# 0004. Each question runs in an isolated, tool-less Claude Code session with a structured answer

- Status: Accepted
- Date: 2026-11-30
- Related: ADR 0003, ADR 0005

## Context

The user's Claude Code is powerful: it can run shell commands, edit files and call any MCP server the user configured. It also loads the user's hooks, skills and settings.
The assistant in an installer only needs to read the installer's state and answer. Any ability to act would bypass the rule that the user approves every command (ADR 0005).

## Decision

Every turn runs with:

| Flag | Why |
| --- | --- |
| `--tools ""` | No built-in tools: no Bash, no file reads or edits, no web access. |
| `--strict-mcp-config` (no `--mcp-config`) | None of the user's MCP servers are loaded. |
| `--settings '{"disableAllHooks":true}'` | The user's hooks do not run. |
| `--disable-slash-commands` | No skills or commands. |
| `--permission-prompts none` | Anything that would need approval is denied; nobody is asked. |
| `--json-schema <schema>` | The only way to answer is `{ "answer": string, "proposal": object or null }`. |
| `--append-system-prompt <rules>` | Role, rules and language (English). |
| `--max-turns 4` | Bounds a single question. |

- The context (redacted machine report, checks, plan, log excerpt of a failed step, matching sections of the official install guide) goes **in the user message** of each turn.
- The installer never writes to `~/.claude/` or any other user configuration file.
- `--bare` is not used, because it would also skip the subscription login.

Verified with Claude Code 2.1.332: the `init` event listed only the `StructuredOutput` tool and no MCP servers.

## Alternatives considered

- **Give Claude read-only tools through our own MCP server.** More flexible context, but more moving parts. The state is small enough to send in the prompt.
- **Use the user's full setup (MCPs, skills, CLAUDE.md).** Right for an engineer's investigation tool, wrong for an installer whose assistant must not act.

## Consequences

- Claude cannot run, read or change anything on the machine, even when a prompt asks it to.
- The user's global `~/.claude/CLAUDE.md` may still be read by Claude Code. It cannot grant tools, so the impact is limited to tone or style.
- Each question resends the current state, which costs some tokens but always reflects what is on screen.
