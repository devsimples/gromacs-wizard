import { chmod, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Plan } from "../types.js";
import { runPlan } from "./run-plan.js";

// A GUI app opened from Finder gets PATH=/usr/bin:/bin:/usr/sbin:/sbin. The machine check finds
// tools in extra folders (Homebrew, login-shell PATH), so the runner must use that same PATH,
// or a plan that calls `cmake` by name fails with ENOENT.
describe("runPlan environment", () => {
  it("runs tools by name from the PATH the machine check used, not only the process PATH", async () => {
    const work = await mkdtemp(join(tmpdir(), "gw-env-"));
    const bin = await mkdtemp(join(tmpdir(), "gw-bin-"));
    const tool = join(bin, "mds-fake-cmake");
    await writeFile(tool, `#!${process.execPath}\nconsole.log("fake cmake ran")\n`);
    await chmod(tool, 0o755);

    const plan: Plan = {
      method: "source",
      version: "2026.4",
      variant: "cpu",
      installPrefix: "/x",
      buildDir: "/x/b",
      sourceDir: "/x/s",
      cmakeOptions: {},
      jobs: 1,
      warnings: [],
      binary: "gmx",
      activation: "",
      steps: [{ id: "configure", label: "configure", command: "mds-fake-cmake", args: [], resumable: true }],
    };
    const lines: string[] = [];
    const outcome = await runPlan(plan, {
      workRoot: work,
      onEvent: (e) => {
        if (e.type === "log") lines.push(e.line);
      },
      deps: {
        availableMemory: async () => 64 * 1024 ** 3,
        env: { ...process.env, PATH: `${bin}:/usr/bin:/bin` },
      },
    });

    expect(outcome).toEqual({ ok: true });
    expect(lines).toContain("fake cmake ran");
  });
});
