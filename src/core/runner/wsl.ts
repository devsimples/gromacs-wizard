import type { Plan, Step } from "../types.js";

/** Linux path inside WSL as seen from Windows. */
export function wslUncPath(distro: string, linuxPath: string): string {
  return `\\\\wsl.localhost\\${distro}${linuxPath.replace(/\//g, "\\")}`;
}

/**
 * Adapts a Linux plan to run from Windows: commands go to `wsl.exe -d <distro> --exec`,
 * files the app downloads are written through the UNC path, and low priority is applied
 * inside WSL. The host memory watchdog cannot reach WSL processes, so it is off.
 */
export function toWslPlan(plan: Plan, distro: string): Plan {
  return { ...plan, steps: plan.steps.map((s) => toWslStep(s, distro)) };
}

function toWslStep(step: Step, distro: string): Step {
  const wsl = (inner: string[]): Pick<Step, "command" | "args"> => ({
    command: "wsl.exe",
    args: ["-d", distro, ...(step.cwd ? ["--cd", step.cwd] : []), "--exec", ...inner],
  });
  const envPrefix = step.env ? ["env", ...Object.entries(step.env).map(([k, v]) => `${k}=${v}`)] : [];
  const { env: _env, cwd: _cwd, ...rest } = step;

  if (step.id === "bootstrap" && step.url && step.file) {
    const binDir = step.file.slice(0, step.file.lastIndexOf("/"));
    const root = binDir.slice(0, binDir.lastIndexOf("/"));
    return {
      ...rest,
      ...wsl(["sh", "-c", 'mkdir -p "$1" && curl -fsSL "$2" | tar -xj -C "$1" bin/micromamba', "sh", root, step.url]),
    };
  }

  if (step.id === "extract" && step.command === "tar" && step.args) {
    const target = step.args[step.args.indexOf("-C") + 1] ?? "";
    const file = step.args[step.args.indexOf("-xzf") + 1] ?? "";
    return { ...rest, ...wsl(["sh", "-c", 'mkdir -p "$1" && tar -xzf "$2" -C "$1"', "sh", target, file]) };
  }

  if (step.command) {
    const inner = [...envPrefix, ...(step.heavy ? ["nice", "-n", "10"] : []), step.command, ...(step.args ?? [])];
    return { ...rest, ...wsl(inner), heavy: false };
  }

  return { ...rest, ...(step.file ? { file: wslUncPath(distro, step.file) } : {}) };
}
