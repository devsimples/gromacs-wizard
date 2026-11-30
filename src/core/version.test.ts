import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { compareVersions, atLeast } from "./version.js";

describe("compareVersions", () => {
  it("orders numeric components numerically, not lexically", () => {
    expect(compareVersions("3.28", "3.9")).toBe(1);
  });

  it("treats missing components as zero", () => {
    expect(compareVersions("12.1", "12.1.0")).toBe(0);
  });

  it("is antisymmetric for any versions", () => {
    const ver = fc.array(fc.nat(999), { minLength: 1, maxLength: 4 }).map((a) => a.join("."));
    fc.assert(
      fc.property(ver, ver, (a, b) => compareVersions(a, b) === -compareVersions(b, a)),
    );
  });
});

describe("atLeast", () => {
  it("answers false when the version is unknown", () => {
    expect(atLeast(undefined, "11")).toBe(false);
  });
});
