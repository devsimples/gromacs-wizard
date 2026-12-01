import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { machine } from "../testing.js";
import {
  type AiContext,
  contextLog,
  contextMachineReport,
  parseRstSections,
  searchGuide,
  validateProposal,
} from "./tools.js";

const guide = parseRstSections(readFileSync("resources/guide/install-guide-2026.4.rst", "utf8"));

function ctx(over: Partial<AiContext> = {}): AiContext {
  return {
    report: machine({ disk: { path: "/home/ana/gromacs" } }),
    checks: [],
    logs: {},
    redact: { home: "/home/ana", user: "ana", hostname: "lab-pc" },
    guide,
    ...over,
  };
}

describe("parseRstSections", () => {
  it("splits the guide into sections at underlined titles", () => {
    const s = parseRstSections("Intro\n=====\n\ntext a\n\nGPU support\n~~~~~~~~~~~\n\ntext b\n");
    expect(s).toEqual([
      { title: "Intro", body: "text a" },
      { title: "GPU support", body: "text b" },
    ]);
  });
});

describe("searchGuide", () => {
  it("finds the official guide section about OpenMP on macOS", () => {
    expect(searchGuide(guide, "OpenMP macOS Apple clang")[0]?.body).toMatch(
      /Apple has unfortunately explicitly disabled/,
    );
  });
});

describe("contextMachineReport", () => {
  it("does not expose the user's home path", () => {
    const out = contextMachineReport(ctx());
    expect(out).not.toContain("/home/ana");
    expect(out).toContain("~/gromacs");
  });
});

describe("contextLog", () => {
  it("returns the excerpt around the first error, without personal data", () => {
    const log = "ok\n/home/ana/src/foo.cpp:3:1: error: boom\nmore";
    const out = contextLog(ctx({ logs: { build: log } }), "build", 1);
    expect(out).toContain("~/src/foo.cpp:3:1: error: boom");
    expect(out).not.toContain("/home/ana");
  });
});

describe("validateProposal", () => {
  it("keeps a proposal that passes validation", () => {
    const r = validateProposal(ctx(), { overrides: { GMX_SIMD: "AVX2_256" }, rationale: "Xeon Silver" });
    expect(r.proposal).toEqual({ overrides: { GMX_SIMD: "AVX2_256" }, rationale: "Xeon Silver" });
  });

  it("rejects an invalid proposal and explains why", () => {
    const r = validateProposal(ctx(), { overrides: { CMAKE_CXX_FLAGS: "-O0" }, rationale: "x" });
    expect(r.proposal).toBeUndefined();
    expect(r.errors[0]).toMatch(/CMAKE_CXX_FLAGS/);
  });
});
