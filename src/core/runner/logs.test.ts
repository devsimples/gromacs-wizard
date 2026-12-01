import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { firstErrorExcerpt, redact } from "./logs.js";

describe("redact", () => {
  const ctx = { home: "/home/ana", user: "ana", hostname: "lab-pc-07" };

  it("replaces home, user name and hostname with placeholders", () => {
    const log = "-- Installing: /home/ana/gromacs/bin/gmx\nana@lab-pc-07 built by ana";
    expect(redact(log, ctx)).toBe("-- Installing: ~/gromacs/bin/gmx\n<user>@<host> built by <user>");
  });

  it("removes Anthropic API keys", () => {
    expect(redact("key=sk-ant-api03-AbC_123-xyz done", ctx)).toBe("key=<redacted> done");
  });

  it("never leaves home, user name or hostname in the text", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom("/home/ana", "ana", "lab-pc-07", " x ", "/usr/lib", "\n")), (parts) => {
        const out = redact(parts.join(""), ctx);
        return !out.includes("/home/ana") && !/\bana\b/.test(out) && !out.includes("lab-pc-07");
      }),
    );
  });
});

describe("firstErrorExcerpt", () => {
  it("returns the lines around the first compile error", () => {
    const lines = Array.from({ length: 50 }, (_, i) => `[ ${i}%] Building CXX object x${i}.o`);
    lines[30] = "/src/gromacs/foo.cpp:12:5: error: 'bar' was not declared in this scope";
    lines[40] = "make[2]: *** [x] Error 1";
    const ex = firstErrorExcerpt(lines.join("\n"), 3);
    expect(ex.split("\n")).toEqual(lines.slice(27, 34));
  });

  it("recognizes a fatal CMake error", () => {
    const log =
      "-- Detecting CXX compiler ABI info\nCMake Error at cmake/gmxManageOpenMP.cmake:56 (message):\n  OpenMP support requested\n-- Configuring incomplete";
    expect(firstErrorExcerpt(log, 1)).toContain("CMake Error at cmake/gmxManageOpenMP.cmake:56");
  });

  it("without an error, returns the end of the log", () => {
    expect(firstErrorExcerpt("a\nb\nc\nd", 1)).toBe("c\nd");
  });
});
