#!/usr/bin/env node
// Installer CLI: the same engine without the UI. Useful for testing and remote support.
import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import os from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { ask } from "../core/ai/assistant.js";
import { detectLocalClaude } from "../core/ai/claude/detect.js";
import { type GuideSection, parseRstSections } from "../core/ai/tools.js";
import { canProceed } from "../core/rules/checks.js";
import { FEATURE_LABELS } from "../core/rules/features.js";
import type { FeatureId, InstallMethod, Plan } from "../core/types.js";
import { fetchVersions, install, makePlan, probeSession, type Session } from "../core/wizard.js";

const HELP = `MD Simples — GROMACS installer (powered by DevSimples, https://devsimples.com.br/)

Usage: md-simples <command> [options]

Commands:
  probe              Check the machine and show the results
  versions           List stable GROMACS versions
  plan               Show the installation plan (nothing runs)
  install            Run the plan (asks for confirmation; --yes skips it)
  ask "<question>"   Ask the assistant, through the Claude Code installed on this computer

Options:
  --version <v>      GROMACS version (default: latest known stable)
  --method <m>       source | conda | brew (default: recommended)
  --enable <f,...>   Turn features on: ${Object.keys(FEATURE_LABELS).join(", ")}
  --disable <f,...>  Turn features off
  --set K=V          Advanced CMake option (validated); can repeat
  --jobs <n>         Build jobs
  --install-root <p> Installation folder (default: ~/gromacs)
  --work-root <p>    Working folder for downloads and builds (default: ~/.mdsimples)
  --json             JSON output
  --yes              Do not ask for confirmation
`;

const ICON = { green: "✔", yellow: "!", red: "✖" } as const;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      version: { type: "string" },
      method: { type: "string" },
      enable: { type: "string" },
      disable: { type: "string" },
      set: { type: "string", multiple: true },
      jobs: { type: "string" },
      "install-root": { type: "string" },
      "work-root": { type: "string" },
      json: { type: "boolean" },
      yes: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  const cmd = positionals[0];
  if (!cmd || values.help) {
    process.stdout.write(HELP);
    return;
  }

  if (cmd === "versions") {
    const list = await fetchVersions();
    console.log(values.json ? JSON.stringify(list) : list.join("\n"));
    return;
  }

  const session = await probeSession({
    ...(values.version ? { version: values.version } : {}),
    ...(values["install-root"] ? { installRoot: values["install-root"] } : {}),
    ...(values["work-root"] ? { workRoot: values["work-root"] } : {}),
  });

  if (cmd === "probe") {
    if (values.json) console.log(JSON.stringify({ report: session.report, checks: session.checks }, null, 2));
    else printProbe(session);
    return;
  }

  const features = { ...session.defaults };
  for (const f of csv(values.enable)) features[f as FeatureId] = true;
  for (const f of csv(values.disable)) features[f as FeatureId] = false;
  const overrides = Object.fromEntries((values.set ?? []).map((kv) => kv.split("=", 2) as [string, string]));
  const plan = makePlan(session, {
    features,
    method: (values.method as InstallMethod | undefined) ?? session.recommendation.method,
    overrides,
    ...(values.jobs ? { jobs: Number(values.jobs) } : {}),
  });

  if (cmd === "plan") {
    if (values.json) console.log(JSON.stringify(plan, null, 2));
    else printPlan(plan);
    return;
  }

  if (cmd === "ask") {
    const question = positionals.slice(1).join(" ").trim();
    if (!question) {
      console.error('Usage: md-simples ask "<question>"');
      process.exitCode = 1;
      return;
    }
    const claude = await detectLocalClaude();
    if (!claude.found) {
      console.error(claude.reason);
      process.exitCode = 1;
      return;
    }
    const cwd = join(session.paths.workRoot, "assistant");
    await mkdir(cwd, { recursive: true });
    console.error(`Asking your Claude Code ${claude.version}…`);
    const r = await ask({
      claude: { path: claude.path, env: claude.env },
      cwd,
      session: { id: randomUUID(), started: false },
      ctx: {
        report: session.report,
        checks: session.checks,
        plan,
        logs: {},
        redact: { home: os.homedir(), user: os.userInfo().username, hostname: os.hostname() },
        guide: await loadGuide(),
      },
      question,
      screen: "CLI",
    });
    if (!r.ok) {
      console.error(r.error);
      process.exitCode = 1;
      return;
    }
    if (values.json) {
      console.log(JSON.stringify(r, null, 2));
      return;
    }
    console.log(r.answer);
    if (r.proposal) console.log(`\nSuggested change (validated): ${JSON.stringify(r.proposal)}`);
    if (r.rejected) console.log(`\nA suggested change was discarded: ${r.rejected.join(" ")}`);
    return;
  }

  if (cmd === "install") {
    if (!canProceed(session.checks)) {
      printProbe(session);
      console.error("\nThere are blocking items (✖). Fix them before installing.");
      process.exitCode = 2;
      return;
    }
    printPlan(plan);
    if (!values.yes) {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      const answer = (await rl.question("\nRun this plan? [y/N] ")).trim().toLowerCase();
      rl.close();
      if (answer !== "y" && answer !== "yes") return;
    }
    const ac = new AbortController();
    process.on("SIGINT", () => ac.abort());
    const outcome = await install(plan, session, {
      signal: ac.signal,
      onEvent: (e) => {
        if (e.type === "stepStart") console.log(`\n[${e.index + 1}/${e.total}] ${e.label}`);
        else if (e.type === "stepDone" && e.skipped) console.log("  (already done, skipping)");
        else if (e.type === "log") console.log(`  ${e.line}`);
        else if (e.type === "watchdog")
          console.log(e.action === "pause" ? "  ⏸ Low memory: build paused" : "  ▶ Memory freed: build resumed");
        else if (e.type === "warning") console.log(`  ! ${e.message}`);
      },
    });
    if (outcome.ok) {
      console.log(`\n✔ GROMACS installed. To use it in a new terminal:\n  ${plan.activation}`);
    } else if ("cancelled" in outcome) {
      console.log("\nInstallation cancelled. Run the same command again to continue where it stopped.");
      process.exitCode = 130;
    } else {
      console.error(
        `\n✖ Failed at "${outcome.failedStep}": ${outcome.message}\nFull log: ${outcome.logFile}\n\n${outcome.excerpt}`,
      );
      process.exitCode = 1;
    }
    return;
  }

  process.stdout.write(HELP);
  process.exitCode = 1;
}

function printProbe(s: Session) {
  const r = s.report;
  console.log(
    `Machine: ${r.os.distro ?? r.os.platform} (${r.os.arch}) · ${r.cpu.model} · ${r.cpu.physicalCores} cores`,
  );
  console.log(`GPUs: ${r.gpus.map((g) => g.model).join(", ") || "none"}\n`);
  for (const c of s.checks) {
    console.log(`${ICON[c.level]} ${c.title}: ${c.detail}`);
    if (c.fix) console.log(`    → ${c.fix}`);
  }
  console.log(`\nRecommendation: ${s.recommendation.method} — ${s.recommendation.reason}`);
}

function printPlan(p: Plan) {
  console.log(`GROMACS ${p.version} · method ${p.method} · variant ${p.variant}`);
  if (p.installPrefix) console.log(`Install into: ${p.installPrefix}`);
  if (p.method === "source") console.log(`Build jobs: ${p.jobs}`);
  for (const w of p.warnings) console.log(`! ${w}`);
  console.log("\nSteps:");
  p.steps.forEach((st, i) => {
    const cmd = st.command ? `${st.command} ${(st.args ?? []).join(" ")}` : (st.url ?? st.file ?? "");
    console.log(`  ${i + 1}. ${st.label}\n     ${cmd}`);
  });
  console.log(`\nActivation: ${p.activation}`);
}

/** The bundled install guide sits two folders up from both src/cli and out/cli. */
async function loadGuide(): Promise<GuideSection[]> {
  try {
    const url = new URL("../../resources/guide/install-guide-2026.4.rst", import.meta.url);
    return parseRstSections(await readFile(url, "utf8"));
  } catch {
    return [];
  }
}

function csv(v: string | undefined): string[] {
  return (v ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
