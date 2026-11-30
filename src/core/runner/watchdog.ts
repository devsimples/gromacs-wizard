export interface WatchdogConfig {
  pauseBelowBytes: number;
  resumeAboveBytes: number;
}

export type WatchdogAction = "pause" | "resume" | "hold" | "continue";

/** Decides what to do with the build from available RAM, with hysteresis to avoid flapping. */
export function watchdogDecision(
  s: { freeBytes: number; paused: boolean },
  cfg: WatchdogConfig,
): WatchdogAction {
  if (s.paused) return s.freeBytes >= cfg.resumeAboveBytes ? "resume" : "hold";
  return s.freeBytes < cfg.pauseBelowBytes ? "pause" : "continue";
}
