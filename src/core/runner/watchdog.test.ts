import { describe, expect, it } from "vitest";
import { watchdogDecision } from "./watchdog.js";

const GiB = 1024 ** 3;
const cfg = { pauseBelowBytes: 1 * GiB, resumeAboveBytes: 2 * GiB };

describe("watchdogDecision", () => {
  it("pauses the build when available RAM drops below the threshold", () => {
    expect(watchdogDecision({ freeBytes: 0.5 * GiB, paused: false }, cfg)).toBe("pause");
  });

  it("resumes only after passing the resume threshold (hysteresis)", () => {
    expect(watchdogDecision({ freeBytes: 1.5 * GiB, paused: true }, cfg)).toBe("hold");
    expect(watchdogDecision({ freeBytes: 2.5 * GiB, paused: true }, cfg)).toBe("resume");
  });

  it("carries on when there is memory to spare", () => {
    expect(watchdogDecision({ freeBytes: 8 * GiB, paused: false }, cfg)).toBe("continue");
  });
});
