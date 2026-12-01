import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildClaudeArgs } from "./args.js";
import { extractMarked, isSupportedVersion, MIN_CLAUDE_VERSION, parseClaudeVersion } from "./detect.js";
import { encodeUserMessage, JsonLineSplitter, readResult } from "./stream.js";

const schema = { type: "object", properties: { answer: { type: "string" } }, required: ["answer"] };

describe("buildClaudeArgs", () => {
  const args = buildClaudeArgs({
    sessionId: "abc",
    mode: "start",
    jsonSchema: schema,
    appendSystemPrompt: "Be brief.",
  });

  it("runs headless with stream-json in and out", () => {
    expect(args.slice(0, 6)).toEqual([
      "-p",
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--verbose",
    ]);
  });

  it("creates the session with a fixed id, or resumes it", () => {
    expect(args).toEqual(expect.arrayContaining(["--session-id", "abc"]));
    const resumed = buildClaudeArgs({ sessionId: "abc", mode: "resume", jsonSchema: schema });
    expect(resumed).toEqual(expect.arrayContaining(["--resume", "abc"]));
    expect(resumed).not.toContain("--session-id");
  });

  it("isolates the session: no built-in tools, no MCP servers, no hooks, no slash commands, nobody to approve prompts", () => {
    const pairs = (flag: string) => args[args.indexOf(flag) + 1];
    expect(pairs("--tools")).toBe("");
    expect(args).toContain("--strict-mcp-config");
    expect(JSON.parse(pairs("--settings") ?? "{}")).toEqual({ disableAllHooks: true });
    expect(args).toContain("--disable-slash-commands");
    expect(pairs("--permission-prompts")).toBe("none");
  });

  it("passes the JSON schema and the extra system prompt", () => {
    expect(JSON.parse(args[args.indexOf("--json-schema") + 1] ?? "")).toEqual(schema);
    expect(args[args.indexOf("--append-system-prompt") + 1]).toBe("Be brief.");
  });
});

describe("JsonLineSplitter", () => {
  it("returns the same events however the stream is chunked", () => {
    const events = [
      { type: "system", subtype: "init" },
      { type: "result", subtype: "success" },
    ];
    const text = `${events.map((e) => JSON.stringify(e)).join("\n")}\n`;
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: text.length }), { maxLength: 6 }), (cuts) => {
        const s = new JsonLineSplitter();
        const points = [...new Set(cuts)].sort((a, b) => a - b);
        const out: unknown[] = [];
        let last = 0;
        for (const p of [...points, text.length]) {
          out.push(...s.push(text.slice(last, p)));
          last = p;
        }
        out.push(...s.flush());
        return JSON.stringify(out) === JSON.stringify(events);
      }),
    );
  });

  it("wraps lines that are not JSON instead of throwing", () => {
    expect(new JsonLineSplitter().push("oops\n")).toEqual([{ type: "unparsed", raw: "oops" }]);
  });
});

describe("encodeUserMessage", () => {
  it("encodes one user turn as a stream-json line", () => {
    expect(JSON.parse(encodeUserMessage("hi"))).toEqual({
      type: "user",
      message: { role: "user", content: [{ type: "text", text: "hi" }] },
    });
  });
});

describe("readResult", () => {
  it("reads the structured output, cost and success flag from the result event", () => {
    const ev = {
      type: "result",
      subtype: "success",
      is_error: false,
      structured_output: { answer: "ok" },
      total_cost_usd: 0.03,
    };
    expect(readResult(ev)).toEqual({ ok: true, subtype: "success", structuredOutput: { answer: "ok" }, costUsd: 0.03 });
  });

  it("marks errors and ignores other events", () => {
    expect(readResult({ type: "result", subtype: "error_max_turns", is_error: true })).toMatchObject({
      ok: false,
      subtype: "error_max_turns",
    });
    expect(readResult({ type: "assistant" })).toBeUndefined();
  });
});

describe("Claude Code version", () => {
  it("parses the version printed by claude --version", () => {
    expect(parseClaudeVersion("2.1.332 (Claude Code)\n")).toBe("2.1.332");
  });

  it("requires a version with every flag the assistant uses", () => {
    expect(isSupportedVersion(MIN_CLAUDE_VERSION)).toBe(true);
    expect(isSupportedVersion("2.0.1")).toBe(false);
  });
});

describe("extractMarked", () => {
  it("reads the PATH printed between markers, ignoring shell banners around it", () => {
    expect(extractMarked("Welcome!\n__MDS_BEGIN__/usr/bin:/opt/homebrew/bin__MDS_END__\nbye")).toBe(
      "/usr/bin:/opt/homebrew/bin",
    );
    expect(extractMarked("no markers")).toBeUndefined();
  });
});
