import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Plan, Step } from "../types.js";
import { type RunnerEvent, runPlan } from "./run-plan.js";

const node = process.execPath;
const GiB = 1024 ** 3;

function planWith(steps: Step[]): Plan {
  return {
    method: "source",
    version: "2026.4",
    variant: "cpu",
    installPrefix: "/x",
    buildDir: "/x/b",
    sourceDir: "/x/s",
    cmakeOptions: {},
    jobs: 1,
    warnings: [],
    steps,
    binary: "gmx",
    activation: "",
  };
}
const nodeStep = (id: Step["id"], code: string, extra: Partial<Step> = {}): Step => ({
  id,
  label: id,
  command: node,
  args: ["-e", code],
  resumable: true,
  ...extra,
});

async function run(plan: Plan, workRoot: string, opts: { memory?: number[]; signal?: AbortSignal } = {}) {
  const events: RunnerEvent[] = [];
  const mem = [...(opts.memory ?? [])];
  const outcome = await runPlan(plan, {
    workRoot,
    onEvent: (e) => events.push(e),
    ...(opts.signal ? { signal: opts.signal } : {}),
    deps: {
      availableMemory: async () => (mem.length > 1 ? (mem.shift() as number) : (mem[0] ?? 64 * GiB)),
      watchdogIntervalMs: 30,
      watchdog: { pauseBelowBytes: 1 * GiB, resumeAboveBytes: 2 * GiB },
    },
  });
  return { outcome, events };
}

describe("runPlan", () => {
  it("runs steps in order and, the second time, skips the finished ones", async () => {
    const work = await mkdtemp(join(tmpdir(), "gw-"));
    const plan = planWith([nodeStep("configure", "console.log('cfg')"), nodeStep("build", "console.log('bld')")]);
    const first = await run(plan, work);
    expect(first.outcome).toEqual({ ok: true });
    expect(first.events.filter((e) => e.type === "stepDone").map((e) => e.stepId)).toEqual(["configure", "build"]);

    const second = await run(plan, work);
    expect(second.events.filter((e) => e.type === "stepDone").every((e) => e.type === "stepDone" && e.skipped)).toBe(
      true,
    );
  });

  it("stops at the first failing step and returns the error excerpt", async () => {
    const work = await mkdtemp(join(tmpdir(), "gw-"));
    const plan = planWith([
      nodeStep("configure", "console.log('ok')"),
      nodeStep("build", "console.log('compilando'); console.error('foo.cpp:1:1: error: boom'); process.exit(2)"),
      nodeStep("install", "console.log('nunca')"),
    ]);
    const { outcome, events } = await run(plan, work);
    expect(outcome).toMatchObject({ ok: false, failedStep: "build", code: 2 });
    expect(outcome.ok === false && "excerpt" in outcome && outcome.excerpt).toMatch(/error: boom/);
    expect(events.some((e) => e.type === "stepStart" && e.stepId === "install")).toBe(false);
  });

  it("refuses a file whose md5 differs from the published one", async () => {
    const work = await mkdtemp(join(tmpdir(), "gw-"));
    const file = join(work, "t.tar.gz");
    await writeFile(file, "tampered contents");
    const plan = planWith([
      { id: "verify", label: "v", file, md5: "fbe7d5071dee17e3f448502b1fd30d55", resumable: true },
    ]);
    const { outcome } = await run(plan, work);
    expect(outcome).toMatchObject({ ok: false, failedStep: "verify" });
    expect(outcome.ok === false && "message" in outcome && outcome.message).toMatch(/md5/);
  });

  it("pauses a heavy step when memory runs out and resumes when it comes back", async () => {
    const work = await mkdtemp(join(tmpdir(), "gw-"));
    const plan = planWith([nodeStep("build", "setTimeout(() => console.log('fim'), 400)", { heavy: true })]);
    const { outcome, events } = await run(plan, work, { memory: [0.5 * GiB, 0.5 * GiB, 1.5 * GiB, 4 * GiB] });
    expect(outcome).toEqual({ ok: true });
    const actions = events.filter((e) => e.type === "watchdog").map((e) => e.type === "watchdog" && e.action);
    expect(actions).toEqual(["pause", "resume"]);
  });

  it("cancels the installation when the user asks", async () => {
    const work = await mkdtemp(join(tmpdir(), "gw-"));
    const ac = new AbortController();
    const plan = planWith([nodeStep("build", "setTimeout(() => {}, 60000)")]);
    setTimeout(() => ac.abort(), 150);
    const { outcome } = await run(plan, work, { signal: ac.signal });
    expect(outcome).toEqual({ ok: false, cancelled: true });
  });
});
