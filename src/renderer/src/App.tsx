import { useCallback, useEffect, useMemo, useState } from "react";
import type { Proposal } from "../../core/ai/tools";
import type { RunnerEvent, RunOutcome } from "../../core/runner/run-plan";
import type { FeatureId, InstallMethod, Plan, StepId } from "../../core/types";
import type { SessionView } from "../../shared/api";
import { AiPanel } from "./AiPanel";
import {
  CheckScreen,
  DoneScreen,
  FeaturesScreen,
  InstallScreen,
  LicenseScreen,
  MethodScreen,
  type StepState,
  SummaryScreen,
  TestsScreen,
  WelcomeScreen,
} from "./screens";

export const SCREENS = [
  "Welcome",
  "Licenses",
  "Machine check",
  "Features",
  "Method",
  "Summary",
  "Installation",
  "Tests",
  "Done",
] as const;

export interface WizardState {
  aiEnabled: boolean;
  licenseAccepted: boolean;
  session?: SessionView;
  probing: boolean;
  probeError?: string;
  versions: string[];
  version: string;
  features: Partial<Record<FeatureId, boolean>>;
  method?: InstallMethod;
  installRoot: string;
  overrides: Record<string, string>;
  jobs?: number;
  plan?: Plan;
  planError?: string;
  planReviewed: boolean;
  steps: Partial<Record<StepId, StepState>>;
  log: string[];
  paused: boolean;
  outcome?: RunOutcome;
  installing: boolean;
  warnings: string[];
}

const initial: WizardState = {
  aiEnabled: false,
  licenseAccepted: false,
  probing: false,
  versions: [],
  version: "2026.4",
  features: {},
  installRoot: "",
  overrides: {},
  planReviewed: false,
  steps: {},
  log: [],
  paused: false,
  installing: false,
  warnings: [],
};

export type Update = (patch: Partial<WizardState> | ((s: WizardState) => Partial<WizardState>)) => void;

export function App() {
  const [screen, setScreen] = useState(0);
  const [state, setState] = useState<WizardState>(initial);
  const [aiOpen, setAiOpen] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState<string | undefined>();

  const update: Update = useCallback(
    (patch) => setState((s) => ({ ...s, ...(typeof patch === "function" ? patch(s) : patch) })),
    [],
  );

  const runProbe = useCallback(async () => {
    update({ probing: true, probeError: undefined });
    try {
      const session = await window.api.probe({
        version: state.version,
        ...(state.installRoot ? { installRoot: state.installRoot } : {}),
      });
      update((s) => ({
        session,
        probing: false,
        features: Object.keys(s.features).length ? s.features : session.defaults,
        installRoot: s.installRoot || session.paths.installRoot,
        method: s.method ?? session.recommendation.method,
      }));
    } catch (err) {
      update({ probing: false, probeError: err instanceof Error ? err.message : String(err) });
    }
  }, [state.version, state.installRoot, update]);

  useEffect(() => {
    void window.api.versions().then((versions) => update((s) => ({ versions, version: versions[0] ?? s.version })));
  }, [update]);

  useEffect(
    () =>
      window.api.onInstallEvent((e: RunnerEvent) => {
        update((s) => applyRunnerEvent(s, e));
      }),
    [update],
  );

  // Entering the machine check screen starts the scan. A failed scan waits for "Try again".
  useEffect(() => {
    if (screen === 2 && !state.session && !state.probing && !state.probeError) void runProbe();
  }, [screen, state.session, state.probing, state.probeError, runProbe]);

  const buildPlan = useCallback(async () => {
    if (!state.method) return;
    try {
      const plan = await window.api.plan({
        version: state.version,
        method: state.method,
        features: state.features,
        overrides: state.overrides,
        ...(state.jobs ? { jobs: state.jobs } : {}),
        installRoot: state.installRoot,
      });
      update({ plan, planError: undefined, planReviewed: false });
    } catch (err) {
      update({ plan: undefined, planError: err instanceof Error ? err.message : String(err) });
    }
  }, [state.method, state.version, state.features, state.overrides, state.jobs, state.installRoot, update]);

  useEffect(() => {
    if (screen === 5) void buildPlan();
  }, [screen, buildPlan]);

  const startInstall = useCallback(async () => {
    update({ installing: true, outcome: undefined, steps: {}, log: [], paused: false, warnings: [] });
    const outcome = await window.api.install();
    update({ installing: false, outcome });
    setScreen(7);
  }, [update]);

  const canNext = useMemo(() => {
    switch (screen) {
      case 1:
        return state.licenseAccepted;
      case 2:
        return Boolean(state.session?.canProceed) && !state.probing;
      case 4:
        return Boolean(state.method && state.installRoot);
      case 5:
        return Boolean(state.plan) && state.planReviewed;
      case 6:
        return false;
      case 7:
        return Boolean(state.outcome?.ok);
      default:
        return screen < SCREENS.length - 1;
    }
  }, [screen, state]);

  const next = () => {
    if (screen === 5) {
      setScreen(6);
      void startInstall();
      return;
    }
    setScreen((n) => Math.min(n + 1, SCREENS.length - 1));
  };
  const back = () => setScreen((n) => Math.max(0, n - 1));

  const askAi = (q: string) => {
    setAiOpen(true);
    setPendingQuestion(q);
  };

  const applyProposal = (p: Proposal) => {
    update((s) => ({
      features: { ...s.features, ...(p.features ?? {}) },
      overrides: { ...s.overrides, ...(p.overrides ?? {}) },
      ...(p.jobs ? { jobs: p.jobs } : {}),
      ...(p.method ? { method: p.method } : {}),
      plan: undefined,
      outcome: undefined,
    }));
    setScreen(5);
  };

  const props = { state, update, askAi, aiEnabled: state.aiEnabled };

  return (
    <div className={`app ${aiOpen ? "with-ai" : ""}`}>
      <aside className="sidebar">
        <div className="brand">
          <img src="./logo.png" alt="" />
          <div>
            <strong>MD Simples</strong>
            <span>GROMACS installer</span>
          </div>
        </div>
        <ol className="steps">
          {SCREENS.map((name, i) => (
            <li key={name} className={i === screen ? "current" : i < screen ? "done" : ""}>
              <span className="dot">{i < screen ? "✓" : i + 1}</span>
              {name}
            </li>
          ))}
        </ol>
        {state.aiEnabled && (
          <button type="button" className="ai-toggle" onClick={() => setAiOpen((o) => !o)}>
            {aiOpen ? "Close assistant" : "Ask the AI"}
          </button>
        )}
        <a className="powered" href="https://devsimples.com.br/" target="_blank" rel="noreferrer">
          Powered by <strong>DevSimples</strong>
        </a>
      </aside>

      <main className="content">
        <div className="screen">
          {screen === 0 && <WelcomeScreen {...props} />}
          {screen === 1 && <LicenseScreen {...props} />}
          {screen === 2 && <CheckScreen {...props} onRecheck={() => void runProbe()} />}
          {screen === 3 && <FeaturesScreen {...props} />}
          {screen === 4 && <MethodScreen {...props} />}
          {screen === 5 && <SummaryScreen {...props} />}
          {screen === 6 && <InstallScreen {...props} />}
          {screen === 7 && (
            <TestsScreen
              {...props}
              onRetry={() => {
                setScreen(6);
                void startInstall();
              }}
              onEdit={() => setScreen(5)}
            />
          )}
          {screen === 8 && <DoneScreen {...props} />}
        </div>
        <footer className="nav">
          <button type="button" className="secondary" onClick={back} disabled={screen === 0 || state.installing}>
            Back
          </button>
          {screen < SCREENS.length - 1 && (
            <button type="button" className="primary" onClick={next} disabled={!canNext}>
              {screen === 5 ? "Install" : screen === 7 ? "Finish" : "Next"}
            </button>
          )}
          {screen === SCREENS.length - 1 && (
            <button type="button" className="primary" onClick={() => window.close()}>
              Close
            </button>
          )}
        </footer>
      </main>

      {aiOpen && state.aiEnabled && (
        <AiPanel
          screen={SCREENS[screen] ?? ""}
          pendingQuestion={pendingQuestion}
          onConsumed={() => setPendingQuestion(undefined)}
          onApply={applyProposal}
          onClose={() => setAiOpen(false)}
        />
      )}
    </div>
  );
}

function applyRunnerEvent(s: WizardState, e: RunnerEvent): Partial<WizardState> {
  switch (e.type) {
    case "stepStart":
      return { steps: { ...s.steps, [e.stepId]: { status: "running", progress: 0 } } };
    case "stepDone":
      return { steps: { ...s.steps, [e.stepId]: { status: e.skipped ? "skipped" : "done", progress: 1 } } };
    case "progress":
      return { steps: { ...s.steps, [e.stepId]: { status: "running", progress: e.fraction } } };
    case "log":
      return { log: [...s.log.slice(-1500), e.line] };
    case "watchdog":
      return { paused: e.action === "pause" };
    case "warning":
      return { warnings: [...s.warnings, e.message] };
  }
}
