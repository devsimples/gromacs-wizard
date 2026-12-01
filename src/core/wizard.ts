// Orchestration: probe → checks → features → recommendation → plan → install.
// Used by the CLI and by the Electron main process.
import os from "node:os";
import { posix } from "node:path";
import { collectMachineReport } from "./probe/collect.js";
import { toolEnv } from "./probe/env.js";
import { availableMemory, hostPlatform, hostProbeDeps, listWslDistros, wslProbeDeps } from "./probe/host.js";
import { FALLBACK_VERSION, parseReleaseTags, TAGS_URL } from "./releases.js";
import { requirementsFor } from "./requirements.js";
import { checkMachine } from "./rules/checks.js";
import { defaultFeatures, featureAvailability } from "./rules/features.js";
import { type MethodRecommendation, recommendMethod } from "./rules/method.js";
import { decide } from "./rules/plan.js";
import { type RunnerEvent, type RunOutcome, runPlan } from "./runner/run-plan.js";
import { toWslPlan } from "./runner/wsl.js";
import type {
  CheckItem,
  Choices,
  FeatureAvailability,
  FeatureId,
  MachineReport,
  Paths,
  Plan,
  VersionRequirements,
} from "./types.js";

export type Target = { kind: "host" } | { kind: "wsl"; distro: string };

export interface Session {
  report: MachineReport;
  req: VersionRequirements;
  checks: CheckItem[];
  features: FeatureAvailability[];
  defaults: Partial<Record<FeatureId, boolean>>;
  recommendation: MethodRecommendation;
  paths: Paths;
  target: Target;
  version: string;
}

export interface ProbeOptions {
  version?: string;
  installRoot?: string;
  workRoot?: string;
}

export async function probeSession(opts: ProbeOptions = {}): Promise<Session> {
  const version = opts.version ?? FALLBACK_VERSION;
  const req = requirementsFor(version);
  let target: Target = { kind: "host" };
  let deps = hostProbeDeps();
  let home = os.homedir();
  let hostWsl: MachineReport["os"]["wsl"] | undefined;

  if (hostPlatform() === "windows") {
    const distros = await listWslDistros();
    const distro = distros.find((d) => !/docker/i.test(d));
    hostWsl = { available: Boolean(distro), distros };
    if (distro) {
      deps = await wslProbeDeps(distro, distros);
      home = deps.home;
      target = { kind: "wsl", distro };
    }
  }

  const paths: Paths = {
    installRoot: opts.installRoot ?? posix.join(toPosix(home), "gromacs"),
    workRoot: opts.workRoot ?? posix.join(toPosix(home), ".gromacs-wizard"),
  };
  const report = await collectMachineReport(deps, { installRoot: paths.installRoot });
  if (hostWsl && target.kind === "host") {
    // Windows without WSL: the report describes Windows itself, and the check blocks.
    report.os = { ...report.os, platform: "windows", wsl: hostWsl };
  }

  const features = featureAvailability(report, req);
  const defaults = defaultFeatures(features);
  return {
    report,
    req,
    checks: checkMachine(report, req),
    features,
    defaults,
    recommendation: recommendMethod(report, defaults, req),
    paths,
    target,
    version,
  };
}

export function makePlan(s: Session, choices: Omit<Choices, "version"> & { version?: string }): Plan {
  const version = choices.version ?? s.version;
  const plan = decide(s.report, { ...choices, version }, requirementsFor(version), s.paths);
  return s.target.kind === "wsl" ? toWslPlan(plan, s.target.distro) : plan;
}

export async function install(
  plan: Plan,
  s: Session,
  opts: { onEvent: (e: RunnerEvent) => void; signal?: AbortSignal },
): Promise<RunOutcome> {
  return runPlan(plan, {
    workRoot:
      s.target.kind === "wsl"
        ? `\\\\wsl.localhost\\${s.target.distro}${s.paths.workRoot.replace(/\//g, "\\")}`
        : s.paths.workRoot,
    onEvent: opts.onEvent,
    ...(opts.signal ? { signal: opts.signal } : {}),
    deps: {
      availableMemory,
      // Same PATH the machine check used, so tools it found (e.g. Homebrew's cmake) can be started.
      env: await toolEnv(),
      fetchText: async (url) => (await fetch(url, { signal: AbortSignal.timeout(15_000) })).text(),
    },
  });
}

/** Published stable versions (official GitLab tags), with a local fallback. */
export async function fetchVersions(): Promise<string[]> {
  try {
    const res = await fetch(TAGS_URL, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(String(res.status));
    const list = parseReleaseTags(await res.text());
    return list.length ? list : [FALLBACK_VERSION];
  } catch {
    return [FALLBACK_VERSION];
  }
}

function toPosix(p: string): string {
  return p.replace(/\\/g, "/");
}
