/** Everything needed to start or resume one headless Claude Code session. */
export interface ClaudeSessionSpec {
  sessionId: string;
  /** `start` creates the session with `--session-id`; `resume` continues it with `--resume`. */
  mode: "start" | "resume";
  jsonSchema: object;
  appendSystemPrompt?: string;
  /** Shown in `/resume` inside Claude Code. Only applied when the session is created. */
  name?: string;
  maxTurns?: number;
}

const STREAM_FLAGS = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"];

/**
 * Arguments for `claude`. The session is isolated on purpose (ADR 0004): no built-in tools,
 * no MCP servers, no user hooks, no skills or slash commands, and nobody to answer permission
 * prompts. The only way Claude can answer is the structured output defined by `jsonSchema`.
 */
export function buildClaudeArgs(spec: ClaudeSessionSpec): string[] {
  const args = [...STREAM_FLAGS];
  if (spec.mode === "start") {
    args.push("--session-id", spec.sessionId);
    if (spec.name) args.push("--name", spec.name);
  } else {
    args.push("--resume", spec.sessionId);
  }
  args.push(
    "--tools",
    "",
    "--strict-mcp-config",
    "--settings",
    JSON.stringify({ disableAllHooks: true }),
    "--disable-slash-commands",
    "--permission-prompts",
    "none",
    "--json-schema",
    JSON.stringify(spec.jsonSchema),
    "--max-turns",
    String(spec.maxTurns ?? 4),
  );
  if (spec.appendSystemPrompt) args.push("--append-system-prompt", spec.appendSystemPrompt);
  return args;
}
