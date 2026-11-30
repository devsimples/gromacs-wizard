// Contract between the UI (renderer) and the main process, exposed by the preload script.
import type { Proposal } from "../core/ai/tools.js";
import type { MethodRecommendation } from "../core/rules/method.js";
import type { PatchValidation, PlanPatch } from "../core/rules/patch.js";
import type { RunOutcome, RunnerEvent } from "../core/runner/run-plan.js";
import type {
  CheckItem,
  FeatureAvailability,
  FeatureId,
  InstallMethod,
  MachineReport,
  Paths,
  Plan,
} from "../core/types.js";

export interface SessionView {
  report: MachineReport;
  checks: CheckItem[];
  canProceed: boolean;
  features: FeatureAvailability[];
  defaults: Partial<Record<FeatureId, boolean>>;
  recommendation: MethodRecommendation;
  paths: Paths;
  target: { kind: "host" } | { kind: "wsl"; distro: string };
  version: string;
}

export interface PlanRequest {
  version: string;
  method: InstallMethod;
  features: Partial<Record<FeatureId, boolean>>;
  overrides: Record<string, string>;
  jobs?: number;
  installRoot: string;
}

/** Whether the user's local Claude Code can be used by the assistant. */
export type AiStatus = { available: true; version: string } | { available: false; reason: string };

export type AiEvent =
  | { type: "answer"; answer: string; proposal?: Proposal; rejected?: string[] }
  | { type: "error"; message: string };

export interface WizardApi {
  probe(opts: { version?: string; installRoot?: string }): Promise<SessionView>;
  versions(): Promise<string[]>;
  recommend(features: Partial<Record<FeatureId, boolean>>): Promise<MethodRecommendation>;
  plan(req: PlanRequest): Promise<Plan>;
  validatePatch(patch: PlanPatch): Promise<PatchValidation>;
  chooseFolder(current: string): Promise<string | undefined>;
  install(): Promise<RunOutcome>;
  cancelInstall(): Promise<void>;
  onInstallEvent(cb: (e: RunnerEvent) => void): () => void;
  addToShellProfile(): Promise<{ ok: boolean; file?: string; message?: string }>;
  copyReport(): Promise<string>;
  openExternal(url: string): Promise<void>;
  ai: {
    status(): Promise<AiStatus>;
    ask(question: string, screen: string): Promise<void>;
    /** Starts a new conversation (new Claude Code session). */
    reset(): Promise<void>;
    onEvent(cb: (e: AiEvent) => void): () => void;
  };
}

declare global {
  interface Window {
    api: WizardApi;
  }
}
