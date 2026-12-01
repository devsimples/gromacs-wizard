// Context the assistant sends to Claude, and validation of what Claude proposes.
// Everything is redacted before it leaves this module.
import { type PlanPatch, validatePatch } from "../rules/patch.js";
import { firstErrorExcerpt, type RedactContext, redact } from "../runner/logs.js";
import type { CheckItem, MachineReport, Plan, StepId } from "../types.js";

export interface GuideSection {
  title: string;
  body: string;
}

export interface AiContext {
  report: MachineReport;
  checks: CheckItem[];
  plan?: Plan;
  logs: Partial<Record<StepId, string>>;
  /** Step that failed in the last install attempt, if any. */
  failedStep?: StepId;
  redact: RedactContext;
  guide: GuideSection[];
}

export type Proposal = PlanPatch & { rationale: string };

const HEADING = /^([=\-~^"*+#])\1{3,}\s*$/;

/** Splits a reStructuredText file into sections (title + body). */
export function parseRstSections(text: string): GuideSection[] {
  const lines = text.split(/\r?\n/);
  const sections: GuideSection[] = [];
  let current: { title: string; body: string[] } | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const next = lines[i + 1] ?? "";
    if (line.trim() && !HEADING.test(line) && HEADING.test(next) && next.trim().length >= line.trim().length) {
      if (current) sections.push({ title: current.title, body: current.body.join("\n").trim() });
      current = { title: line.trim(), body: [] };
      i++;
      continue;
    }
    current?.body.push(line);
  }
  if (current) sections.push({ title: current.title, body: current.body.join("\n").trim() });
  return sections.filter((s) => s.body.length > 0);
}

/** Keyword search; titles weigh more than the body. */
export function searchGuide(guide: GuideSection[], query: string, limit = 3): GuideSection[] {
  const terms = query
    .toLowerCase()
    .split(/\W+/)
    .filter((t) => t.length > 2);
  return guide
    .map((s) => {
      const title = s.title.toLowerCase();
      const body = s.body.toLowerCase();
      const score = terms.reduce((acc, t) => acc + (title.includes(t) ? 5 : 0) + countOf(body, t), 0);
      return { s, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.s);
}

export function contextMachineReport(ctx: AiContext): string {
  return redact(JSON.stringify({ report: ctx.report, checks: ctx.checks }, null, 1), ctx.redact);
}

export function contextPlan(ctx: AiContext): string {
  if (!ctx.plan) return "No plan yet: the user has not reached the Summary screen.";
  const p = ctx.plan;
  const summary = {
    method: p.method,
    version: p.version,
    variant: p.variant,
    gpuBackend: p.gpuBackend ?? "none",
    jobs: p.jobs,
    cmakeOptions: p.cmakeOptions,
    warnings: p.warnings,
    steps: p.steps.map((s) => ({
      id: s.id,
      label: s.label,
      command: [s.command, ...(s.args ?? [])].filter(Boolean).join(" ") || s.url,
    })),
  };
  return redact(JSON.stringify(summary, null, 1), ctx.redact);
}

export function contextLog(ctx: AiContext, step: StepId, lines = 25): string {
  const log = ctx.logs[step];
  if (!log) return `No log for step "${step}".`;
  return redact(firstErrorExcerpt(log, lines), ctx.redact);
}

export function contextGuide(ctx: AiContext, query: string): string {
  const hits = searchGuide(ctx.guide, query);
  if (!hits.length) return "Nothing relevant found in the installation guide.";
  return hits.map((h) => `## ${h.title}\n${h.body.slice(0, 3000)}`).join("\n\n");
}

/** Runs a proposal through the same allowlist the UI uses. Rejected proposals never reach the user. */
export function validateProposal(ctx: AiContext, input: Proposal): { proposal?: Proposal; errors: string[] } {
  const { rationale: _rationale, ...patch } = input;
  const v = validatePatch(patch, ctx.report);
  return v.ok ? { proposal: input, errors: [] } : { errors: v.errors };
}

function countOf(haystack: string, needle: string): number {
  let n = 0;
  let i = haystack.indexOf(needle);
  while (i !== -1) {
    n++;
    i = haystack.indexOf(needle, i + needle.length);
  }
  return n;
}
