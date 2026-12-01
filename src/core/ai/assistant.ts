// The assistant talks to the Claude Code CLI already installed and logged in on the user's
// machine (ADR 0003). No API key is asked for or stored. The session is isolated (ADR 0004):
// Claude gets the context in the prompt and can only answer through a structured output.
import { type LocalClaude, runClaudeTurn } from "./claude/runtime.js";
import {
  type AiContext,
  contextGuide,
  contextLog,
  contextMachineReport,
  contextPlan,
  type Proposal,
  validateProposal,
} from "./tools.js";

export const SYSTEM_PROMPT = `You are the assistant inside MD Simples, a visual installer for GROMACS made by DevSimples.
You explain and diagnose for students and researchers who are not system administrators. Answer in English, briefly and plainly.

Rules:
- You cannot run anything. A deterministic rules engine builds the installation plan and the user approves it.
- To suggest a change to the plan, fill "proposal". It is checked against an allowlist and only applied if the user accepts it. Otherwise set "proposal" to null.
- Never tell the user to paste shell commands as the main fix.
- Base technical answers on the machine report, the plan, the logs and the official installation guide excerpts in the message. Name the guide section when you use it.
- If you do not know, say so and suggest the official forum (gromacs.bioexcel.eu) with the report the installer can copy.
- Do not invent versions, CMake options or requirements.`;

const FEATURE_IDS = [
  "gpu",
  "mpi",
  "double",
  "plumed",
  "colvars",
  "h5md",
  "nnpot",
  "hwloc",
  "regressionTests",
  "gmxapi",
];

/** Structured output Claude must return. */
export const ANSWER_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["answer", "proposal"],
  properties: {
    answer: { type: "string", description: "Answer to show the user, in English, plain text." },
    proposal: {
      anyOf: [
        { type: "null" },
        {
          type: "object",
          additionalProperties: false,
          required: ["rationale"],
          properties: {
            rationale: { type: "string", description: "One or two sentences for the user explaining the change." },
            features: {
              type: "object",
              additionalProperties: false,
              properties: Object.fromEntries(FEATURE_IDS.map((f) => [f, { type: "boolean" }])),
            },
            overrides: {
              type: "object",
              description:
                "Allowed CMake options only, e.g. GMX_SIMD or CMAKE_CUDA_ARCHITECTURES. GPU, MPI and double precision are features: change them under features, never here.",
              additionalProperties: { type: "string" },
            },
            jobs: { type: "integer", minimum: 1 },
            method: { enum: ["source", "conda", "brew"] },
          },
        },
      ],
    },
  },
} as const;

export interface AssistantSession {
  /** UUID of the Claude Code session; the conversation continues with `--resume`. */
  id: string;
  started: boolean;
}

export interface AskOptions {
  claude: LocalClaude;
  /** Working directory for Claude Code: a folder of the installer, never a user project. */
  cwd: string;
  session: AssistantSession;
  ctx: AiContext;
  question: string;
  screen: string;
  signal?: AbortSignal;
}

export type AskOutcome =
  | { ok: true; answer: string; proposal?: Proposal; rejected?: string[]; costUsd?: number }
  | { ok: false; error: string };

export async function ask(o: AskOptions): Promise<AskOutcome> {
  const turn = await runClaudeTurn(
    o.claude,
    {
      sessionId: o.session.id,
      mode: o.session.started ? "resume" : "start",
      jsonSchema: ANSWER_SCHEMA,
      appendSystemPrompt: SYSTEM_PROMPT,
      name: "MD Simples assistant",
    },
    buildTurnPrompt(o.ctx, o.question, o.screen),
    { cwd: o.cwd, ...(o.signal ? { signal: o.signal } : {}) },
  );

  if (turn.cancelled) return { ok: false, error: "Cancelled." };
  const r = turn.result;
  if (!r?.ok || !isAnswer(r.structuredOutput)) {
    const detail = turn.stderr.trim().split("\n").slice(-3).join(" ") || r?.text || `exit code ${turn.exitCode}`;
    return { ok: false, error: `Claude Code did not answer (${r?.subtype ?? "no result"}): ${detail}` };
  }
  o.session.started = true;

  const out = r.structuredOutput;
  const base = { ok: true as const, answer: out.answer, ...(r.costUsd !== undefined ? { costUsd: r.costUsd } : {}) };
  if (!out.proposal) return base;
  const v = validateProposal(o.ctx, out.proposal);
  return v.proposal ? { ...base, proposal: v.proposal } : { ...base, rejected: v.errors };
}

/** The user turn: current state of the installer, redacted, followed by the question. */
export function buildTurnPrompt(ctx: AiContext, question: string, screen: string): string {
  const parts = [
    `Current screen: ${screen}`,
    `<machine_report>\n${contextMachineReport(ctx)}\n</machine_report>`,
    `<plan>\n${contextPlan(ctx)}\n</plan>`,
  ];
  if (ctx.failedStep)
    parts.push(`<failed_step id="${ctx.failedStep}">\n${contextLog(ctx, ctx.failedStep)}\n</failed_step>`);
  const guideQuery = [question, ...ctx.checks.filter((c) => c.level !== "green").map((c) => c.title)].join(" ");
  parts.push(`<install_guide_excerpts>\n${contextGuide(ctx, guideQuery)}\n</install_guide_excerpts>`);
  parts.push(`Question:\n${question}`);
  return parts.join("\n\n");
}

function isAnswer(v: unknown): v is { answer: string; proposal: Proposal | null } {
  return typeof v === "object" && v !== null && typeof (v as { answer?: unknown }).answer === "string";
}
