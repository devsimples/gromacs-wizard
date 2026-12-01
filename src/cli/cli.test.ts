// The CLI as a user runs it: a real process and a real (read-only) check of this machine.
// Nothing is installed: only commands that print are exercised.
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Plan } from "../core/types.js";

const CLI = fileURLToPath(new URL("./index.ts", import.meta.url));

function cli(...args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, ["--import", "tsx", CLI, ...args], { timeout: 60_000 }, (err, stdout, stderr) =>
      resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout, stderr }),
    );
  });
}

describe("gromacs-wizard CLI", { timeout: 60_000 }, () => {
  it("prints the usage with --help, without checking the machine", async () => {
    const r = await cli("--help");
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/^gromacs-wizard — step-by-step installer for GROMACS/);
    expect(r.stdout).toContain("--enable <f,...>   Turn features on: gpu, mpi, double");
  });

  it("prints the usage when no command is given", async () => {
    const r = await cli();
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("Usage: gromacs-wizard <command> [options]");
  });

  it("fails with the usage for an unknown command", async () => {
    const r = await cli("frobnicate");
    expect(r.code).toBe(1);
    expect(r.stdout).toContain("Usage: gromacs-wizard <command> [options]");
  });

  it("reports the machine and the checks as JSON", async () => {
    const r = await cli("probe", "--json");
    expect(r.code).toBe(0);
    const out = JSON.parse(r.stdout) as { report: { cpu: { logicalCores: number } }; checks: { level: string }[] };
    expect(out.report.cpu.logicalCores).toBeGreaterThan(0);
    expect(out.checks.length).toBeGreaterThan(0);
    for (const c of out.checks) expect(["green", "yellow", "red"]).toContain(c.level);
  });

  it("builds the plan from the options, without running it", async () => {
    const r = await cli(
      "plan",
      "--json",
      "--method",
      "source",
      "--version",
      "2026.4",
      "--install-root",
      "/tmp/gw-cli-test",
      "--enable",
      "double",
      "--disable",
      "regressionTests",
      "--set",
      "GMX_SIMD=SSE2",
      "--jobs",
      "1",
    );
    expect(r.code).toBe(0);
    const plan = JSON.parse(r.stdout) as Plan;
    expect(plan).toMatchObject({ method: "source", version: "2026.4", jobs: 1 });
    expect(plan.installPrefix.startsWith("/tmp/gw-cli-test/")).toBe(true);
    expect(plan.cmakeOptions).toMatchObject({ GMX_DOUBLE: "ON", GMX_SIMD: "SSE2" });
    expect(plan.steps.map((s) => s.id)).not.toContain("test");
  });

  it("prints a readable plan", async () => {
    const r = await cli("plan", "--method", "source", "--install-root", "/tmp/gw-cli-test");
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/^GROMACS \d{4}\.\d+ · method source · variant /);
    expect(r.stdout).toContain("Install into: /tmp/gw-cli-test/");
    expect(r.stdout).toMatch(/\n {2}\d+\. Download GROMACS/);
    expect(r.stdout).toContain("\nActivation: ");
  });

  it("asks for a question before calling the assistant", async () => {
    const r = await cli("ask");
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('Usage: gromacs-wizard ask "<question>"');
  });
});
