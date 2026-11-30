#!/usr/bin/env node
// Stand-in for the `claude` CLI in tests. Reads one stream-json user turn from stdin,
// records argv and the prompt to $FAKE_CLAUDE_LOG, and answers with $FAKE_CLAUDE_OUTPUT
// as the structured output (or fails when $FAKE_CLAUDE_FAIL is set).
import { appendFileSync } from "node:fs";

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => (input += c));
process.stdin.on("end", () => {
  const line = input.split("\n").find((l) => l.trim());
  const prompt = line ? JSON.parse(line).message.content[0].text : "";
  if (process.env.FAKE_CLAUDE_LOG) {
    appendFileSync(process.env.FAKE_CLAUDE_LOG, `${JSON.stringify({ argv: process.argv.slice(2), prompt })}\n`);
  }
  const emit = (e) => process.stdout.write(`${JSON.stringify(e)}\n`);
  emit({ type: "system", subtype: "init", model: "claude-test", tools: ["StructuredOutput"], mcp_servers: [] });
  if (process.env.FAKE_CLAUDE_FAIL) {
    process.stderr.write("Not logged in. Run claude to log in.\n");
    emit({ type: "result", subtype: "error_during_execution", is_error: true });
    process.exit(1);
  }
  emit({ type: "assistant", message: { content: [{ type: "tool_use", name: "StructuredOutput" }] } });
  emit({
    type: "result",
    subtype: "success",
    is_error: false,
    structured_output: JSON.parse(process.env.FAKE_CLAUDE_OUTPUT ?? '{"answer":"ok","proposal":null}'),
    total_cost_usd: 0.01,
  });
});
