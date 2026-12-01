import { describe, expect, it } from "vitest";
import { requirementsFor } from "../requirements.js";
import { decide } from "../rules/plan.js";
import { machine } from "../testing.js";
import { toWslPlan, wslUncPath } from "./wsl.js";

const req = requirementsFor("2026.4");
const paths = { workRoot: "/home/ana/.gromacs-wizard", installRoot: "/home/ana/gromacs" };
const plan = decide(
  machine({ cpu: { physicalCores: 4 } }),
  { version: "2026.4", method: "source", features: { regressionTests: true } },
  req,
  paths,
);
const wsl = toWslPlan(plan, "Ubuntu-24.04");
const step = (id: string) => wsl.steps.find((s) => s.id === id);

describe("wslUncPath", () => {
  it("converts a Linux path to the UNC path Windows sees", () => {
    expect(wslUncPath("Ubuntu-24.04", "/home/ana/a.tar.gz")).toBe(
      "\\\\wsl.localhost\\Ubuntu-24.04\\home\\ana\\a.tar.gz",
    );
  });
});

describe("toWslPlan", () => {
  it("runs commands inside the distribution through wsl.exe --exec", () => {
    expect(step("configure")).toMatchObject({ command: "wsl.exe" });
    expect(step("configure")?.args?.slice(0, 4)).toEqual(["-d", "Ubuntu-24.04", "--exec", "cmake"]);
  });

  it("applies low priority inside WSL and turns off the Windows watchdog", () => {
    const build = step("build");
    expect(build?.args?.slice(3, 7)).toEqual(["nice", "-n", "10", "cmake"]);
    expect(build?.heavy).toBe(false);
  });

  it("accesses downloaded files through the UNC path", () => {
    expect(step("download")?.file).toBe(
      "\\\\wsl.localhost\\Ubuntu-24.04\\home\\ana\\.gromacs-wizard\\downloads\\gromacs-2026.4.tar.gz",
    );
    expect(step("verify")?.file).toMatch(/^\\\\wsl\.localhost\\/);
  });

  it("creates the target folder before extracting, passing paths as positional arguments", () => {
    expect(step("extract")?.args).toEqual([
      "-d",
      "Ubuntu-24.04",
      "--exec",
      "sh",
      "-c",
      'mkdir -p "$1" && tar -xzf "$2" -C "$1"',
      "sh",
      "/home/ana/.gromacs-wizard/src",
      "/home/ana/.gromacs-wizard/downloads/gromacs-2026.4.tar.gz",
    ]);
  });
});
