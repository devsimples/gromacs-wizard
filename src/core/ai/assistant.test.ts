import { chmodSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { machine } from "../testing.js";
import { type AssistantSession, ask, buildTurnPrompt } from "./assistant.js";
import type { AiContext } from "./tools.js";

const fake = resolve("fixtures/fake-claude.mjs");
chmodSync(fake, 0o755);

const ctx = (): AiContext => ({
  report: machine({ disk: { path: "/home/ana/gromacs" } }),
  checks: [{ id: "cmake", level: "yellow", title: "CMake", detail: "CMake not found." }],
  logs: {},
  redact: { home: "/home/ana", user: "ana", hostname: "lab-pc" },
  guide: [{ title: "SIMD support", body: "AVX2_256 is faster on Xeon Silver." }],
});

function run(output: object | undefined, session: AssistantSession, extraEnv: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "mds-ai-"));
  const log = join(dir, "calls.jsonl");
  const env = {
    ...process.env,
    FAKE_CLAUDE_LOG: log,
    ...(output ? { FAKE_CLAUDE_OUTPUT: JSON.stringify(output) } : {}),
    ...extraEnv,
  };
  const outcome = ask({
    claude: { path: fake, env },
    cwd: dir,
    session,
    ctx: ctx(),
    question: "Why SIMD?",
    screen: "Summary",
  });
  const calls = () =>
    readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as { argv: string[]; prompt: string });
  return { outcome, calls };
}

describe("ask", () => {
  it("returns the answer and a proposal that passed validation", async () => {
    const session = { id: "11111111-1111-4111-8111-111111111111", started: false };
    const { outcome } = run(
      { answer: "Use AVX2_256.", proposal: { rationale: "Xeon Silver", overrides: { GMX_SIMD: "AVX2_256" } } },
      session,
    );
    expect(await outcome).toEqual({
      ok: true,
      answer: "Use AVX2_256.",
      proposal: { rationale: "Xeon Silver", overrides: { GMX_SIMD: "AVX2_256" } },
      costUsd: 0.01,
    });
  });

  it("drops a proposal the validator rejects and says why", async () => {
    const session = { id: "22222222-2222-4222-8222-222222222222", started: false };
    const { outcome } = run(
      { answer: "Try this.", proposal: { rationale: "x", overrides: { CMAKE_CXX_FLAGS: "-O0" } } },
      session,
    );
    const r = await outcome;
    expect(r.ok && r.proposal).toBeFalsy();
    expect(r.ok && r.rejected?.[0]).toMatch(/CMAKE_CXX_FLAGS/);
  });

  it("starts the session on the first question and resumes it afterwards", async () => {
    const session = { id: "33333333-3333-4333-8333-333333333333", started: false };
    const first = run({ answer: "a", proposal: null }, session);
    await first.outcome;
    expect(session.started).toBe(true);
    expect(first.calls()[0]?.argv).toEqual(expect.arrayContaining(["--session-id", session.id]));
    const second = run({ answer: "b", proposal: null }, session);
    await second.outcome;
    expect(second.calls()[0]?.argv).toEqual(expect.arrayContaining(["--resume", session.id]));
  });

  it("never sends personal paths or names to Claude", async () => {
    const session = { id: "44444444-4444-4444-8444-444444444444", started: false };
    const { outcome, calls } = run({ answer: "a", proposal: null }, session);
    await outcome;
    const prompt = calls()[0]?.prompt ?? "";
    expect(prompt).not.toContain("/home/ana");
    expect(prompt).not.toContain("lab-pc");
  });

  it("reports a clear error when Claude Code fails, for example when it is not logged in", async () => {
    const session = { id: "55555555-5555-4555-8555-555555555555", started: false };
    const { outcome } = run(undefined, session, { FAKE_CLAUDE_FAIL: "1" });
    const r = await outcome;
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/Not logged in/);
    expect(session.started).toBe(false);
  });
});

describe("buildTurnPrompt", () => {
  it("includes the screen, the checks, the relevant guide section and the question", () => {
    const p = buildTurnPrompt(ctx(), "Is AVX2_256 better for my Xeon Silver SIMD?", "Summary");
    expect(p).toContain("Current screen: Summary");
    expect(p).toContain("CMake not found.");
    expect(p).toContain("AVX2_256 is faster on Xeon Silver.");
    expect(p.trim().endsWith("Is AVX2_256 better for my Xeon Silver SIMD?")).toBe(true);
  });
});
