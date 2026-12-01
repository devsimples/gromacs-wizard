import { useEffect, useRef, useState } from "react";
import { commandLine } from "../../core/format";
import { FEATURE_LABELS } from "../../core/rules/features";
import type { CheckItem, FeatureId, InstallMethod } from "../../core/types";
import { ClaudeStatus } from "./AiPanel";
import type { Update, WizardState } from "./App";

export interface StepState {
  status: "running" | "done" | "skipped" | "failed";
  progress: number;
}

interface ScreenProps {
  state: WizardState;
  update: Update;
  askAi: (q: string) => void;
  aiEnabled: boolean;
}

const GB = 1024 ** 3;
const gb = (b: number) => `${(b / GB).toFixed(1)} GB`;
const ICON: Record<CheckItem["level"], string> = { green: "✔", yellow: "!", red: "✖" };

function Why({ aiEnabled, askAi, question }: { aiEnabled: boolean; askAi: (q: string) => void; question: string }) {
  if (!aiEnabled) return null;
  return (
    <button type="button" className="why" title="Ask the AI" onClick={() => askAi(question)}>
      Why?
    </button>
  );
}

// 1 ─ Welcome
export function WelcomeScreen({ state, update }: ScreenProps) {
  return (
    <section className="welcome">
      <img className="hero" src="./logo.png" alt="GROMACS Wizard mascot" />
      <h1>Let's install GROMACS</h1>
      <p className="lead">
        This installer checks your computer, asks what you need and installs GROMACS the right way for your machine,
        with tests at the end. Nothing runs until you have seen and approved the plan.
      </p>
      <ul className="bullets">
        <li>Checks the system, memory, disk, compilers and graphics card before starting.</li>
        <li>Installs into your home folder, without asking for an administrator password.</li>
        <li>Builds without freezing the machine: it limits memory use and pauses if memory runs out.</li>
      </ul>
      <div className="card">
        <label className="switch">
          <input type="checkbox" checked={state.aiEnabled} onChange={(e) => update({ aiEnabled: e.target.checked })} />
          <span>
            <strong>Use the AI assistant (optional)</strong>
            <small>
              Claude explains the choices and helps you understand errors, through the Claude Code already installed and
              logged in on this computer. It never runs anything. Without AI, the installer works completely.
            </small>
          </span>
        </label>
        {state.aiEnabled && (
          <div className="key-settings">
            <ClaudeStatus />
          </div>
        )}
      </div>
    </section>
  );
}

// 2 ─ Licenses
export function LicenseScreen({ state, update }: ScreenProps) {
  return (
    <section>
      <h1>Licenses</h1>
      <p className="lead">
        The installer downloads the software from the official sites onto your machine. It does not redistribute
        GROMACS.
      </p>
      <table className="licenses">
        <tbody>
          <tr>
            <td>GROMACS</td>
            <td>GNU LGPL 2.1</td>
            <td>Downloaded from ftp.gromacs.org</td>
          </tr>
          <tr>
            <td>FFTW</td>
            <td>GNU GPL 2</td>
            <td>Built automatically together with GROMACS (when building from source)</td>
          </tr>
          <tr>
            <td>Private environment tools</td>
            <td>Various (conda-forge)</td>
            <td>CMake, compilers and OpenMP, when needed</td>
          </tr>
          <tr>
            <td>CUDA, ROCm, oneAPI</td>
            <td>Vendor licenses</td>
            <td>Only if you already have them installed and use the GPU</td>
          </tr>
          <tr>
            <td>This installer</td>
            <td>Apache 2.0</td>
            <td>Open source</td>
          </tr>
        </tbody>
      </table>
      <p className="muted">
        If you use GROMACS in research, cite the version you used (see the GROMACS CITATION.cff file).
      </p>
      <label className="check">
        <input
          type="checkbox"
          checked={state.licenseAccepted}
          onChange={(e) => update({ licenseAccepted: e.target.checked })}
        />
        I have read and accept the licenses above.
      </label>
    </section>
  );
}

// 3 ─ Machine check
export function CheckScreen({ state, askAi, aiEnabled, onRecheck }: ScreenProps & { onRecheck: () => void }) {
  const s = state.session;
  if (state.probing) return <Loading text="Checking your machine…" />;
  if (state.probeError) return <ErrorBox title="The check failed" message={state.probeError} action={onRecheck} />;
  if (!s) return null;
  const r = s.report;
  return (
    <section>
      <h1>Machine check</h1>
      <div className="facts">
        <Fact
          label="System"
          value={`${r.os.distro ?? r.os.platform} · ${r.os.arch}${s.target.kind === "wsl" ? ` (WSL: ${s.target.distro})` : ""}`}
        />
        <Fact label="Processor" value={`${r.cpu.model} · ${r.cpu.physicalCores} cores`} />
        <Fact label="Memory" value={`${gb(r.memory.freeBytes)} available of ${gb(r.memory.totalBytes)}`} />
        <Fact label="GPU" value={r.gpus.map((g) => g.model).join(", ") || "none"} />
      </div>
      <ul className="checks">
        {s.checks.map((c) => (
          <li key={c.id} className={c.level}>
            <span className="icon">{ICON[c.level]}</span>
            <div>
              <strong>{c.title}</strong>
              <p>{c.detail}</p>
              {c.fix && <p className="fix">→ {c.fix}</p>}
            </div>
            {c.level !== "green" && (
              <Why
                aiEnabled={aiEnabled}
                askAi={askAi}
                question={`Explain the "${c.title}" check item and what I should do.`}
              />
            )}
          </li>
        ))}
      </ul>
      <div className="row">
        <button type="button" className="secondary" onClick={onRecheck}>
          Check again
        </button>
        {!s.canProceed && <span className="blocking">Fix the items marked ✖ to continue.</span>}
      </div>
    </section>
  );
}

// 4 ─ Features
export function FeaturesScreen({ state, update, askAi, aiEnabled }: ScreenProps) {
  const s = state.session;
  if (!s) return null;
  const toggle = (id: FeatureId, on: boolean) => update((st) => ({ features: { ...st.features, [id]: on } }));
  return (
    <section>
      <h1>What to install</h1>
      <p className="lead">The defaults are already tuned for your machine. Change them only if you know you need to.</p>
      <ul className="features">
        {s.features.map((f) => (
          <li key={f.id} className={f.available ? "" : "disabled"}>
            <label className="check">
              <input
                type="checkbox"
                disabled={!f.available}
                checked={Boolean(state.features[f.id])}
                onChange={(e) => toggle(f.id, e.target.checked)}
              />
              <span>
                <strong>{FEATURE_LABELS[f.id].title}</strong>
                <small>{FEATURE_LABELS[f.id].help}</small>
                {f.reason && <small className="reason">{f.reason}</small>}
              </span>
            </label>
            <Why
              aiEnabled={aiEnabled}
              askAi={askAi}
              question={`Do I need "${FEATURE_LABELS[f.id].title}"? Explain it for my machine.`}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

// 5 ─ Method and version
const METHOD_TEXT: Record<InstallMethod, { title: string; text: string }> = {
  source: {
    title: "Build from source",
    text: "Optimized for your processor and GPU, with every feature. Takes longer.",
  },
  conda: {
    title: "Ready-made package (conda-forge)",
    text: "Fast, no compiling. May not use all of your hardware or have every feature.",
  },
  brew: { title: "Ready-made package (Homebrew)", text: "Fast on a Mac. CPU only, the version Homebrew publishes." },
};

export function MethodScreen({ state, update }: ScreenProps) {
  const s = state.session;
  const [rec, setRec] = useState(s?.recommendation);
  // biome-ignore lint/correctness/useExhaustiveDependencies: recommends again only when the features change.
  useEffect(() => {
    void window.api.recommend(state.features).then((r) => {
      setRec(r);
      if (!state.method) update({ method: r.method });
    });
  }, [state.features]);
  if (!s) return null;
  const methods: InstallMethod[] = [
    "source",
    "conda",
    ...(s.report.os.platform === "macos" && s.report.packageManagers.brew ? (["brew"] as const) : []),
  ];
  const choose = async () => {
    const dir = await window.api.chooseFolder(state.installRoot);
    if (dir) update({ installRoot: dir });
  };
  return (
    <section>
      <h1>How to install</h1>
      <div className="methods">
        {methods.map((m) => (
          <label key={m} className={`method ${state.method === m ? "selected" : ""}`}>
            <input type="radio" name="method" checked={state.method === m} onChange={() => update({ method: m })} />
            <strong>
              {METHOD_TEXT[m].title}
              {rec?.method === m && <span className="badge">Recommended</span>}
            </strong>
            <small>{METHOD_TEXT[m].text}</small>
          </label>
        ))}
      </div>
      {rec && <p className="muted">Why this recommendation: {rec.reason}</p>}

      <div className="form">
        <label>
          GROMACS version
          <select
            value={state.version}
            onChange={(e) => update({ version: e.target.value })}
            disabled={state.method !== "source"}
          >
            {(state.versions.length ? state.versions : [state.version]).map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
          {state.method !== "source" && <small>Ready-made packages install the version their channel publishes.</small>}
        </label>
        <label>
          Installation folder
          <div className="row">
            <input value={state.installRoot} onChange={(e) => update({ installRoot: e.target.value })} />
            {s.target.kind === "host" && (
              <button type="button" className="secondary" onClick={() => void choose()}>
                Choose…
              </button>
            )}
          </div>
        </label>
      </div>
      {state.method === "source" && <Advanced state={state} update={update} />}
    </section>
  );
}

function Advanced({ state, update }: Pick<ScreenProps, "state" | "update">) {
  const [open, setOpen] = useState(Object.keys(state.overrides).length > 0 || Boolean(state.jobs));
  const max = state.session?.report.cpu.physicalCores ?? 1;
  const simd = ["", "SSE4.1", "AVX_256", "AVX2_128", "AVX2_256", "AVX_512", "ARM_NEON_ASIMD", "ARM_SVE"];
  return (
    <details open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)} className="advanced">
      <summary>Advanced</summary>
      <div className="form">
        <label>
          SIMD (GMX_SIMD)
          <select
            value={state.overrides.GMX_SIMD ?? ""}
            onChange={(e) =>
              update((s) => {
                const o = { ...s.overrides };
                if (e.target.value) o.GMX_SIMD = e.target.value;
                else delete o.GMX_SIMD;
                return { overrides: o };
              })
            }
          >
            {simd.map((v) => (
              <option key={v} value={v}>
                {v || "Automatic (recommended)"}
              </option>
            ))}
          </select>
        </label>
        <label>
          Build jobs
          <input
            type="number"
            min={1}
            max={max}
            placeholder="Automatic (from available memory)"
            value={state.jobs ?? ""}
            onChange={(e) =>
              update({ jobs: e.target.value ? Math.min(max, Math.max(1, Number(e.target.value))) : undefined })
            }
          />
        </label>
      </div>
    </details>
  );
}

// 6 ─ Summary
export function SummaryScreen({ state, update, askAi, aiEnabled }: ScreenProps) {
  const [tab, setTab] = useState<"summary" | "commands">("summary");
  const p = state.plan;
  if (state.planError) return <ErrorBox title="Could not build the plan" message={state.planError} />;
  if (!p) return <Loading text="Building the plan…" />;
  return (
    <section>
      <h1>Plan summary</h1>
      <div className="tabs">
        <button type="button" className={tab === "summary" ? "active" : ""} onClick={() => setTab("summary")}>
          Summary
        </button>
        <button type="button" className={tab === "commands" ? "active" : ""} onClick={() => setTab("commands")}>
          Commands
        </button>
        {aiEnabled && (
          <button
            type="button"
            className="why"
            onClick={() => askAi("Review this plan for my machine. Is there anything you would change?")}
          >
            Ask the AI about this plan
          </button>
        )}
      </div>
      {tab === "summary" ? (
        <div>
          <ul className="plain">
            <li>
              <strong>GROMACS {p.version}</strong>, {METHOD_TEXT[p.method].title.toLowerCase()}.
            </li>
            <li>
              Variant: <code>{p.variant}</code>
              {p.gpuBackend ? ` (GPU via ${p.gpuBackend})` : " (CPU only)"}; executable <code>{p.binary}</code>.
            </li>
            {p.method !== "brew" && (
              <li>
                Installs into <code>{p.installPrefix}</code>.
              </li>
            )}
            {p.method === "source" && <li>{p.jobs} parallel build job(s), at low priority.</li>}
            {p.envDir && <li>Compiler and tools in a private environment, without touching your system.</li>}
            {p.steps.some((s) => s.id === "test") && <li>Official regression tests at the end.</li>}
          </ul>
          {p.warnings.length > 0 && (
            <div className="warnings">
              {p.warnings.map((w) => (
                <p key={w}>! {w}</p>
              ))}
            </div>
          )}
          <ol className="plan-steps">
            {p.steps.map((s) => (
              <li key={s.id}>{s.label}</li>
            ))}
          </ol>
        </div>
      ) : (
        <pre className="commands">{p.steps.map(commandLine).join("\n\n")}</pre>
      )}
      <label className="check">
        <input
          type="checkbox"
          checked={state.planReviewed}
          onChange={(e) => update({ planReviewed: e.target.checked })}
        />
        I have reviewed the plan and want to install.
      </label>
    </section>
  );
}

// 7 ─ Installation
export function InstallScreen({ state }: ScreenProps) {
  const p = state.plan;
  const [showLog, setShowLog] = useState(false);
  const logRef = useRef<HTMLPreElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: follows the log as lines arrive or when it opens.
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [state.log, showLog]);
  if (!p) return null;
  const doneCount = p.steps.filter((s) => ["done", "skipped"].includes(state.steps[s.id]?.status ?? "")).length;
  return (
    <section>
      <h1>Installing</h1>
      <div className="progress">
        <div style={{ width: `${(doneCount / p.steps.length) * 100}%` }} />
      </div>
      {state.paused && (
        <div className="banner">
          ⏸ Memory is almost full: the build is paused and resumes by itself when memory frees up.
        </div>
      )}
      {state.warnings.map((w) => (
        <div key={w} className="banner">
          ! {w}
        </div>
      ))}
      <ul className="run-steps">
        {p.steps.map((s) => {
          const st = state.steps[s.id];
          const failed =
            !state.installing &&
            state.outcome &&
            !state.outcome.ok &&
            "failedStep" in state.outcome &&
            state.outcome.failedStep === s.id;
          return (
            <li key={s.id} className={failed ? "failed" : (st?.status ?? "pending")}>
              <span className="icon">
                {failed
                  ? "✖"
                  : st?.status === "done" || st?.status === "skipped"
                    ? "✔"
                    : st?.status === "running"
                      ? "●"
                      : "○"}
              </span>
              {s.label}
              {st?.status === "running" && st.progress > 0 && st.progress < 1 && (
                <span className="pct">{Math.round(st.progress * 100)}%</span>
              )}
              {st?.status === "skipped" && <span className="pct">already done</span>}
            </li>
          );
        })}
      </ul>
      <div className="row">
        {state.installing && (
          <button type="button" className="secondary" onClick={() => void window.api.cancelInstall()}>
            Cancel
          </button>
        )}
        <button type="button" className="link" onClick={() => setShowLog((v) => !v)}>
          {showLog ? "Hide log" : "Show log"}
        </button>
      </div>
      {showLog && (
        <pre ref={logRef} className="log">
          {state.log.slice(-400).join("\n")}
        </pre>
      )}
    </section>
  );
}

// 8 ─ Tests / result
export function TestsScreen({
  state,
  askAi,
  aiEnabled,
  onRetry,
  onEdit,
}: ScreenProps & { onRetry: () => void; onEdit: () => void }) {
  const o = state.outcome;
  const [copied, setCopied] = useState(false);
  if (!o) return <Loading text="Waiting for the installation to finish…" />;
  if (o.ok) {
    const tested = state.plan?.steps.some((s) => s.id === "test");
    const version = state.log.find((l) => /GROMACS version:/.test(l));
    return (
      <section>
        <h1>All good</h1>
        <div className="success">
          <p>
            ✔ {tested ? "The official regression tests passed." : "Installation finished (without regression tests)."}
          </p>
          {version && (
            <p>
              ✔ <code>{version.trim()}</code>
            </p>
          )}
        </div>
      </section>
    );
  }
  if ("cancelled" in o) {
    return (
      <section>
        <h1>Installation cancelled</h1>
        <p className="lead">Finished steps are kept. When you try again, the installer continues where it stopped.</p>
        <div className="row">
          <button type="button" className="primary" onClick={onRetry}>
            Continue the installation
          </button>
        </div>
      </section>
    );
  }
  const copy = async () => {
    await window.api.copyReport();
    setCopied(true);
  };
  return (
    <section>
      <h1>The installation failed</h1>
      <p className="lead">
        The step “{state.plan?.steps.find((s) => s.id === o.failedStep)?.label ?? o.failedStep}” failed: {o.message}
      </p>
      <pre className="log">{o.excerpt}</pre>
      <p className="muted">Full log: {o.logFile}</p>
      <div className="row">
        {aiEnabled && (
          <button
            type="button"
            className="primary"
            onClick={() =>
              askAi(
                `The installation failed at step "${o.failedStep}". Diagnose the cause from the log and suggest a fix.`,
              )
            }
          >
            Diagnose with AI
          </button>
        )}
        <button type="button" className="secondary" onClick={() => void copy()}>
          {copied ? "Report copied" : "Copy report for the forum"}
        </button>
        <button type="button" className="secondary" onClick={onEdit}>
          Change the plan
        </button>
        <button type="button" className="secondary" onClick={onRetry}>
          Try again
        </button>
      </div>
      <p className="muted">
        The report does not include your user name, computer name or personal paths. Official forum:{" "}
        <a href="https://gromacs.bioexcel.eu/c/gromacs-user-forum/5" target="_blank" rel="noreferrer">
          gromacs.bioexcel.eu
        </a>
      </p>
    </section>
  );
}

// 9 ─ Done
export function DoneScreen({ state }: ScreenProps) {
  const p = state.plan;
  const [msg, setMsg] = useState<string>();
  if (!p) return null;
  const add = async () => {
    const r = await window.api.addToShellProfile();
    setMsg(r.ok ? `Added to ${r.file}. Open a new terminal.` : r.message);
  };
  const profile = JSON.stringify(
    { version: p.version, method: p.method, features: state.features, overrides: state.overrides },
    null,
    2,
  );
  return (
    <section>
      <h1>GROMACS is ready</h1>
      <p className="lead">To use it in a new terminal:</p>
      <pre className="commands">
        {p.activation}
        {"\n"}
        {p.binary} --version
      </pre>
      <div className="row">
        <button type="button" className="secondary" onClick={() => void navigator.clipboard.writeText(p.activation)}>
          Copy
        </button>
        {(p.activation.startsWith("source") || p.activation.startsWith("export")) && (
          <button type="button" className="secondary" onClick={() => void add()}>
            Activate automatically in every terminal
          </button>
        )}
      </div>
      {msg && <p className="muted">{msg}</p>}
      <h2>Next steps</h2>
      <ul className="plain">
        <li>
          Official getting-started guide:{" "}
          <a href="https://manual.gromacs.org/current/user-guide/getting-started.html" target="_blank" rel="noreferrer">
            manual.gromacs.org
          </a>
        </li>
        <li>To install the same way on other machines, copy the profile below.</li>
      </ul>
      <details className="advanced">
        <summary>Installation profile (JSON)</summary>
        <pre className="commands">{profile}</pre>
        <button type="button" className="secondary" onClick={() => void navigator.clipboard.writeText(profile)}>
          Copy profile
        </button>
      </details>
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="fact">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function Loading({ text }: { text: string }) {
  return (
    <div className="loading">
      <div className="spinner" />
      <p>{text}</p>
    </div>
  );
}

function ErrorBox({ title, message, action }: { title: string; message: string; action?: () => void }) {
  return (
    <div className="error-box">
      <strong>{title}</strong>
      <p>{message}</p>
      {action && (
        <button type="button" className="secondary" onClick={action}>
          Try again
        </button>
      )}
    </div>
  );
}
