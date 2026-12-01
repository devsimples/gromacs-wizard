// Fake of the preload bridge (`window.api`), the renderer's only boundary. Answers come from the
// real rules engine, so the screens see the same data the main process would send.
import { vi } from "vitest";
import { requirementsFor } from "../../core/requirements";
import { canProceed, checkMachine } from "../../core/rules/checks";
import { defaultFeatures, featureAvailability } from "../../core/rules/features";
import { recommendMethod } from "../../core/rules/method";
import { decide } from "../../core/rules/plan";
import type { RunnerEvent, RunOutcome } from "../../core/runner/run-plan";
import { machine } from "../../core/testing";
import type { MachineReport } from "../../core/types";
import type { AiEvent, AiStatus, PlanRequest, SessionView, WizardApi } from "../../shared/api";

export interface FakeApiOptions {
  report?: MachineReport;
  versions?: string[];
  aiStatus?: AiStatus;
  outcome?: RunOutcome;
  probeError?: string;
}

export function sessionView(report: MachineReport, version = "2026.4"): SessionView {
  const req = requirementsFor(version);
  const checks = checkMachine(report, req);
  const features = featureAvailability(report, req);
  const defaults = defaultFeatures(features);
  return {
    report,
    checks,
    canProceed: canProceed(checks),
    features,
    defaults,
    recommendation: recommendMethod(report, defaults, req),
    paths: { installRoot: "/home/ana/gromacs", workRoot: "/home/ana/.gromacs-wizard" },
    target: { kind: "host" },
    version,
  };
}

export function installFakeApi(opts: FakeApiOptions = {}) {
  const report = opts.report ?? machine();
  const view = sessionView(report);
  let runnerListener: ((e: RunnerEvent) => void) | undefined;
  let aiListener: ((e: AiEvent) => void) | undefined;

  const api = {
    probe: vi.fn(async () => {
      if (opts.probeError) throw new Error(opts.probeError);
      return view;
    }),
    versions: vi.fn(async () => opts.versions ?? ["2026.4"]),
    recommend: vi.fn(async (features) => recommendMethod(report, features, requirementsFor("2026.4"))),
    plan: vi.fn(async (req: PlanRequest) =>
      decide(
        report,
        {
          version: req.version,
          method: req.method,
          features: req.features,
          overrides: req.overrides,
          ...(req.jobs ? { jobs: req.jobs } : {}),
        },
        requirementsFor(req.version),
        { ...view.paths, installRoot: req.installRoot },
      ),
    ),
    validatePatch: vi.fn(async () => ({ ok: true, errors: [] })),
    chooseFolder: vi.fn(async () => "/data/gromacs"),
    install: vi.fn(async (): Promise<RunOutcome> => opts.outcome ?? { ok: true }),
    cancelInstall: vi.fn(async () => {}),
    onInstallEvent: vi.fn((cb: (e: RunnerEvent) => void) => {
      runnerListener = cb;
      return () => {
        runnerListener = undefined;
      };
    }),
    addToShellProfile: vi.fn(async () => ({ ok: true, file: "/home/ana/.zshrc" })),
    copyReport: vi.fn(async () => "report"),
    openExternal: vi.fn(async () => {}),
    ai: {
      status: vi.fn(async (): Promise<AiStatus> => opts.aiStatus ?? { available: true, version: "2.1.300" }),
      ask: vi.fn(async () => {}),
      reset: vi.fn(async () => {}),
      onEvent: vi.fn((cb: (e: AiEvent) => void) => {
        aiListener = cb;
        return () => {
          aiListener = undefined;
        };
      }),
    },
  } satisfies WizardApi;

  window.api = api as unknown as WizardApi;
  return {
    api,
    view,
    emitRunner: (e: RunnerEvent) => runnerListener?.(e),
    emitAi: (e: AiEvent) => aiListener?.(e),
  };
}
