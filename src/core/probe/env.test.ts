import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { mergePath } from "./env.js";

describe("mergePath", () => {
  it("appends extra folders that exist and are not already on PATH, keeping the original order first", () => {
    const exists = (p: string) => p !== "/opt/rocm/bin";
    expect(mergePath("/usr/bin:/bin", ["/opt/homebrew/bin", "/usr/bin", "/opt/rocm/bin"], exists)).toBe(
      "/usr/bin:/bin:/opt/homebrew/bin",
    );
  });

  it("never drops a folder that was on PATH and never adds duplicates", () => {
    const dir = fc.constantFrom("/usr/bin", "/bin", "/opt/homebrew/bin", "/usr/local/bin", "/home/u/.local/bin");
    fc.assert(
      fc.property(fc.array(dir), fc.array(dir), (base, extra) => {
        const out = mergePath(base.join(":"), extra, () => true).split(":").filter(Boolean);
        const kept = base.filter(Boolean).every((d) => out.includes(d));
        return kept && new Set(out).size === out.length;
      }),
    );
  });
});
