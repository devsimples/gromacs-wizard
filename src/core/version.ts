/** Compares dotted numeric versions ("3.28", "12.1.0"). Returns -1, 0 or 1. */
export function compareVersions(a: string, b: string): number {
  const pa = parts(a);
  const pb = parts(b);
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

/** True if `version` exists and is >= `minimum`. */
export function atLeast(version: string | undefined, minimum: string): boolean {
  if (!version) return false;
  return compareVersions(version, minimum) >= 0;
}

function parts(v: string): number[] {
  return v.split(".").map((p) => Number.parseInt(p, 10) || 0);
}
