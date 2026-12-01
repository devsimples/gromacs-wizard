import { useEffect, useRef, useState } from "react";
import type { Proposal } from "../../core/ai/tools";
import type { AiStatus } from "../../shared/api";

interface Msg {
  role: "user" | "assistant";
  text: string;
  pending?: boolean;
  proposal?: Proposal;
  rejected?: string[];
  error?: string;
}

const CONSENT_KEY = "gromacs-wizard-ai-consent";

/** Shows whether the user's local Claude Code was found. No API key is ever asked for. */
export function ClaudeStatus() {
  const [status, setStatus] = useState<AiStatus>();
  const check = () => {
    setStatus(undefined);
    void window.api.ai.status().then(setStatus);
  };
  useEffect(check, []);
  if (!status) return <small className="muted">Looking for Claude Code on this computer…</small>;
  if (status.available) {
    return (
      <small className="claude-ok">
        ✔ Using your Claude Code {status.version}, with the account you are already logged in to. No API key needed.
      </small>
    );
  }
  return (
    <div className="claude-missing">
      <small className="reason">{status.reason}</small>
      <button type="button" className="link" onClick={check}>
        Check again
      </button>
    </div>
  );
}

export function AiPanel(props: {
  screen: string;
  pendingQuestion?: string;
  onConsumed: () => void;
  onApply: (p: Proposal) => void;
  onClose: () => void;
}) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState(() => localStorage.getItem(CONSENT_KEY) === "yes");
  const [queued, setQueued] = useState<string>();
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(
    () =>
      window.api.ai.onEvent((e) => {
        setMessages((ms) => {
          const last = ms[ms.length - 1];
          if (last?.role !== "assistant") return ms;
          const reply: Msg =
            e.type === "answer"
              ? {
                  role: "assistant",
                  text: e.answer,
                  ...(e.proposal ? { proposal: e.proposal } : {}),
                  ...(e.rejected ? { rejected: e.rejected } : {}),
                }
              : { role: "assistant", text: "", error: e.message };
          return [...ms.slice(0, -1), reply];
        });
        setBusy(false);
      }),
    [],
  );

  // Block body on purpose: scrollIntoView returns a Promise in recent Chromium, and React would
  // treat a returned value as the effect's cleanup function and crash the whole UI.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolls whenever a message arrives.
  useEffect(() => {
    void endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const dispatch = (q: string) => {
    setBusy(true);
    setMessages((ms) => [...ms, { role: "user", text: q }, { role: "assistant", text: "", pending: true }]);
    void window.api.ai.ask(q, props.screen);
  };

  const send = (q: string) => {
    if (!q.trim() || busy) return;
    if (!consent) {
      setQueued(q);
      return;
    }
    dispatch(q);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs only when the wizard hands over a new question.
  useEffect(() => {
    if (props.pendingQuestion) {
      send(props.pendingQuestion);
      props.onConsumed();
    }
  }, [props.pendingQuestion]);

  const accept = () => {
    localStorage.setItem(CONSENT_KEY, "yes");
    setConsent(true);
    const q = queued;
    setQueued(undefined);
    // Send directly: `send` here still sees the old "no consent" state and would queue again.
    if (q) dispatch(q);
  };

  return (
    <aside className="ai-panel">
      <header>
        <strong>Assistant (Claude)</strong>
        <div>
          <button
            type="button"
            className="link"
            onClick={() => {
              void window.api.ai.reset();
              setMessages([]);
            }}
          >
            New conversation
          </button>
          <button type="button" className="link" onClick={props.onClose} aria-label="Close">
            ✕
          </button>
        </div>
      </header>
      <div className="ai-status">
        <ClaudeStatus />
      </div>

      {!consent && (
        <div className="consent">
          <p>
            <strong>Before sending</strong>
          </p>
          <p>To answer, the assistant uses your Claude Code, which sends to Anthropic:</p>
          <ul>
            <li>the machine report (OS, CPU, memory, GPU, compiler versions);</li>
            <li>the installation plan and log excerpts when you ask for a diagnosis;</li>
            <li>your question.</li>
          </ul>
          <p>
            Before sending, the installer removes your user name, computer name, home folder paths and API keys. Usage
            counts against your Claude account.
          </p>
          <button type="button" className="primary" onClick={accept}>
            Got it, send
          </button>
        </div>
      )}

      <div className="messages">
        {messages.length === 0 && consent && (
          <p className="muted">
            Ask anything about the installation. For example: “Do I need MPI?” or “Why build from source instead of
            using the package?”
          </p>
        )}
        {messages.map((m, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: messages are only appended, or the last one replaced.
          <div key={i} className={`msg ${m.role}`}>
            {m.pending && <p className="muted">Thinking…</p>}
            {m.text && <p>{m.text}</p>}
            {m.error && <p className="reason">{m.error}</p>}
            {m.rejected && (
              <p className="muted">
                A suggested change was discarded because the installer does not allow it: {m.rejected.join(" ")}
              </p>
            )}
            {m.proposal && (
              <div className="proposal">
                <strong>Suggested change</strong>
                <p>{m.proposal.rationale}</p>
                <pre>
                  {JSON.stringify(
                    {
                      features: m.proposal.features,
                      overrides: m.proposal.overrides,
                      jobs: m.proposal.jobs,
                      method: m.proposal.method,
                    },
                    null,
                    1,
                  )}
                </pre>
                <button type="button" className="primary" onClick={() => m.proposal && props.onApply(m.proposal)}>
                  Apply and review the plan
                </button>
              </div>
            )}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <form
        className="ask"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
          setInput("");
        }}
      >
        <input value={input} disabled={busy} placeholder="Your question…" onChange={(e) => setInput(e.target.value)} />
        <button type="submit" className="primary" disabled={busy || !input.trim()}>
          Send
        </button>
      </form>
    </aside>
  );
}
