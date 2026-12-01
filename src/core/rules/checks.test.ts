import { describe, expect, it } from "vitest";
import { requirementsFor } from "../requirements.js";
import { GiB, machine } from "../testing.js";
import { canProceed, checkMachine } from "./checks.js";

const req = requirementsFor("2026.4");
const level = (m: ReturnType<typeof machine>, id: string) => checkMachine(m, req).find((c) => c.id === id)?.level;

describe("checkMachine", () => {
  it("an ordinary Linux workstation passes without red items", () => {
    expect(canProceed(checkMachine(machine(), req))).toBe(true);
  });

  it("blocks an unsupported architecture", () => {
    expect(level(machine({ os: { arch: "ia32" } }), "arch")).toBe("red");
  });

  it("blocks when disk space is not enough", () => {
    expect(level(machine({ disk: { freeBytes: 1 * GiB } }), "disk")).toBe("red");
  });

  it("blocks when available RAM is below what a single job needs", () => {
    expect(level(machine({ memory: { freeBytes: 0.5 * GiB } }), "memory")).toBe("red");
  });

  it("blocks Windows without WSL2 and gives the install command", () => {
    const c = checkMachine(
      machine({ os: { platform: "windows", arch: "x64", wsl: { available: false, distros: [] } } }),
      req,
    ).find((x) => x.id === "wsl");
    expect(c?.level).toBe("red");
    expect(c?.fix).toMatch(/wsl --install/);
  });

  it("blocks when the GROMACS servers cannot be reached", () => {
    expect(level(machine({ network: { gromacsReachable: false } }), "network")).toBe("red");
  });

  it("warns (yellow) about an old compiler, because the installer brings its own", () => {
    expect(level(machine({ toolchain: { gcc: { version: "9.4.0" } } }), "compiler")).toBe("yellow");
  });

  it("warns when CMake is missing or too old", () => {
    expect(level(machine({ toolchain: { cmake: { version: "3.22.1" } } }), "cmake")).toBe("yellow");
  });

  it("warns about a GPU that will not be used", () => {
    const m = machine({ gpus: [{ vendor: "nvidia", model: "RTX 3080", computeCapability: "8.6" }] });
    expect(level(m, "gpu")).toBe("yellow");
  });

  it("warns when the laptop is on battery", () => {
    expect(level(machine({ power: { onBattery: true, percent: 60 } }), "power")).toBe("yellow");
  });

  it("warns about missing OpenMP on macOS", () => {
    const m = machine({
      os: { platform: "macos", arch: "arm64" },
      toolchain: { openmp: false, clang: { version: "17.0.0", apple: true } },
    });
    expect(level(m, "openmp")).toBe("yellow");
  });

  it("every yellow or red item comes with a suggested fix", () => {
    const m = machine({
      disk: { freeBytes: 1 * GiB },
      toolchain: { gcc: { version: "9.4.0" }, cmake: undefined },
      power: { onBattery: true },
    });
    const bad = checkMachine(m, req).filter((c) => c.level !== "green");
    expect(bad.length).toBeGreaterThan(0);
    expect(bad.every((c) => Boolean(c.fix))).toBe(true);
  });
});
