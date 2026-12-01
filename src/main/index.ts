import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, clipboard, dialog, ipcMain, session, shell } from "electron";
import { type AssistantSession, ask } from "../core/ai/assistant.js";
import { type ClaudeDetection, detectLocalClaude } from "../core/ai/claude/detect.js";
import { type AiContext, type GuideSection, parseRstSections } from "../core/ai/tools.js";
import { appendLineOnce, isAllowedExternalUrl, profileFileFor } from "../core/desktop.js";
import { execHost } from "../core/probe/host.js";
import { canProceed } from "../core/rules/checks.js";
import { recommendMethod } from "../core/rules/method.js";
import { type PlanPatch, validatePatch } from "../core/rules/patch.js";
import { redact } from "../core/runner/logs.js";
import type { RunOutcome } from "../core/runner/run-plan.js";
import type { FeatureId, Plan, StepId } from "../core/types.js";
import { fetchVersions, install, makePlan, probeSession, type Session } from "../core/wizard.js";
import type { AiEvent, AiStatus, PlanRequest, SessionView } from "../shared/api.js";

const here = dirname(fileURLToPath(import.meta.url));

// Main-process state (one window, one wizard).
let win: BrowserWindow | undefined;
let current: Session | undefined;
let currentPlan: Plan | undefined;
let lastOutcome: RunOutcome | undefined;
let installAbort: AbortController | undefined;
let aiAbort: AbortController | undefined;
let claude: ClaudeDetection | undefined;
let aiSession: AssistantSession = { id: randomUUID(), started: false };
let guide: GuideSection[] = [];
const logs: Partial<Record<StepId, string>> = {};

function createWindow() {
  win = new BrowserWindow({
    width: 1040,
    height: 760,
    minWidth: 880,
    minHeight: 640,
    title: "MD Simples — GROMACS installer",
    backgroundColor: "#f6f3fc",
    icon: join(here, "../../build/icon.png"),
    webPreferences: {
      preload: join(here, "../preload/index.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e) => e.preventDefault());

  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(join(here, "../renderer/index.html"));

  const smokeDir = process.env.GW_UI_SMOKE;
  if (smokeDir) {
    const w = win;
    w.webContents.once("did-finish-load", () => {
      void import("./smoke.js").then((m) => m.runUiSmoke(w, smokeDir));
    });
  }
}

function view(s: Session): SessionView {
  return {
    report: s.report,
    checks: s.checks,
    canProceed: canProceed(s.checks),
    features: s.features,
    defaults: s.defaults,
    recommendation: s.recommendation,
    paths: s.paths,
    target: s.target,
    version: s.version,
  };
}

function need<T>(v: T | undefined, what: string): T {
  if (!v) throw new Error(`${what} is not available yet.`);
  return v;
}

async function loadGuide() {
  const base = app.isPackaged ? join(process.resourcesPath, "guide") : join(app.getAppPath(), "resources", "guide");
  try {
    guide = parseRstSections(await readFile(join(base, "install-guide-2026.4.rst"), "utf8"));
  } catch {
    guide = [];
  }
}

function redactCtx() {
  return { home: os.homedir(), user: os.userInfo().username, hostname: os.hostname() };
}

/** Claude Code runs in a folder that belongs to the installer, so no project CLAUDE.md is loaded. */
async function assistantCwd(): Promise<string> {
  const dir = join(app.getPath("userData"), "assistant");
  await mkdir(dir, { recursive: true });
  return dir;
}

function registerIpc() {
  ipcMain.handle("probe", async (_e, opts: { version?: string; installRoot?: string }) => {
    // MDS_INSTALL_ROOT / MDS_WORK_ROOT override the default folders (demos, CI, screenshots).
    const installRoot = opts.installRoot ?? process.env.MDS_INSTALL_ROOT;
    const workRoot = process.env.MDS_WORK_ROOT;
    current = await probeSession({
      ...opts,
      ...(installRoot ? { installRoot } : {}),
      ...(workRoot ? { workRoot } : {}),
    });
    return view(current);
  });

  ipcMain.handle("versions", () => fetchVersions());

  ipcMain.handle("recommend", (_e, features: Partial<Record<FeatureId, boolean>>) => {
    const s = need(current, "The machine check");
    return recommendMethod(s.report, features, s.req);
  });

  ipcMain.handle("plan", (_e, req: PlanRequest) => {
    const s = need(current, "The machine check");
    const safe = validatePatch({ overrides: req.overrides, ...(req.jobs ? { jobs: req.jobs } : {}) }, s.report);
    if (!safe.ok) throw new Error(safe.errors.join(" "));
    s.paths = { ...s.paths, installRoot: req.installRoot };
    currentPlan = makePlan(s, {
      version: req.version,
      method: req.method,
      features: req.features,
      overrides: req.overrides,
      ...(req.jobs ? { jobs: req.jobs } : {}),
    });
    return currentPlan;
  });

  ipcMain.handle("validatePatch", (_e, patch: PlanPatch) =>
    validatePatch(patch, need(current, "The machine check").report),
  );

  ipcMain.handle("chooseFolder", async (_e, currentPath: string) => {
    if (current?.target.kind === "wsl") return undefined; // WSL folders: edit the text field
    const r = await dialog.showOpenDialog(need(win, "The window"), {
      defaultPath: currentPath,
      properties: ["openDirectory", "createDirectory"],
    });
    return r.canceled ? undefined : r.filePaths[0];
  });

  ipcMain.handle("install", async (): Promise<RunOutcome> => {
    const s = need(current, "The machine check");
    const plan = need(currentPlan, "The plan");
    installAbort = new AbortController();
    for (const k of Object.keys(logs)) delete logs[k as StepId];
    lastOutcome = await install(plan, s, {
      signal: installAbort.signal,
      onEvent: (e) => {
        if (e.type === "log") logs[e.stepId] = `${logs[e.stepId] ?? ""}${e.line}\n`;
        win?.webContents.send("install:event", e);
      },
    });
    installAbort = undefined;
    return lastOutcome;
  });

  ipcMain.handle("cancelInstall", () => installAbort?.abort());

  ipcMain.handle("addToShellProfile", async () => {
    const s = need(current, "The machine check");
    const plan = need(currentPlan, "The plan");
    const line = plan.activation;
    if (!line.startsWith("source ") && !line.startsWith("export ")) {
      return { ok: false, message: "Nothing to add: gmx is already on your PATH." };
    }
    if (s.target.kind === "wsl") {
      const r = await execHost("wsl.exe", [
        "-d",
        s.target.distro,
        "--exec",
        "sh",
        "-c",
        'grep -qxF "$1" "$HOME/.bashrc" || printf "\\n# Added by MD Simples (GROMACS)\\n%s\\n" "$1" >> "$HOME/.bashrc"',
        "sh",
        line,
      ]);
      return r.code === 0
        ? { ok: true, file: "~/.bashrc (WSL)" }
        : { ok: false, message: "Could not write to ~/.bashrc in WSL." };
    }
    const file = join(os.homedir(), profileFileFor(process.env.SHELL));
    const before = existsSync(file) ? await readFile(file, "utf8") : "";
    await writeFile(file, appendLineOnce(before, line));
    return { ok: true, file: file.replace(os.homedir(), "~") };
  });

  ipcMain.handle("copyReport", () => {
    const s = need(current, "The machine check");
    const parts = [
      "## MD Simples — GROMACS installation report",
      "```json",
      JSON.stringify(
        { report: s.report, checks: s.checks, plan: currentPlan?.cmakeOptions, method: currentPlan?.method },
        null,
        1,
      ),
      "```",
      ...Object.entries(logs).map(
        ([id, l]) => `### Log: ${id}\n\`\`\`\n${(l ?? "").split("\n").slice(-60).join("\n")}\n\`\`\``,
      ),
    ];
    const text = redact(parts.join("\n"), redactCtx());
    clipboard.writeText(text);
    return text;
  });

  ipcMain.handle("openExternal", (_e, url: string) => {
    if (isAllowedExternalUrl(url)) return shell.openExternal(url);
    return undefined;
  });

  // ---- Assistant: the user's local Claude Code (ADR 0003) ----
  ipcMain.handle("ai:status", async (): Promise<AiStatus> => {
    claude = await detectLocalClaude();
    return claude.found ? { available: true, version: claude.version } : { available: false, reason: claude.reason };
  });

  ipcMain.handle("ai:reset", () => {
    aiAbort?.abort();
    aiSession = { id: randomUUID(), started: false };
  });

  ipcMain.handle("ai:ask", async (_e, question: string, screen: string) => {
    const send = (ev: AiEvent) => win?.webContents.send("ai:event", ev);
    claude ??= await detectLocalClaude();
    if (!claude.found) {
      send({ type: "error", message: claude.reason });
      return;
    }
    const s = need(current, "The machine check");
    const failed = lastOutcome && !lastOutcome.ok && "failedStep" in lastOutcome ? lastOutcome.failedStep : undefined;
    const ctx: AiContext = {
      report: s.report,
      checks: s.checks,
      ...(currentPlan ? { plan: currentPlan } : {}),
      ...(failed ? { failedStep: failed } : {}),
      logs,
      redact: redactCtx(),
      guide,
    };
    aiAbort = new AbortController();
    try {
      const r = await ask({
        claude: { path: claude.path, env: claude.env },
        cwd: await assistantCwd(),
        session: aiSession,
        ctx,
        question,
        screen,
        signal: aiAbort.signal,
      });
      if (r.ok) {
        send({
          type: "answer",
          answer: r.answer,
          ...(r.proposal ? { proposal: r.proposal } : {}),
          ...(r.rejected ? { rejected: r.rejected } : {}),
        });
      } else {
        send({ type: "error", message: r.error });
      }
    } catch (err) {
      send({ type: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      aiAbort = undefined;
    }
  });
}

app.whenReady().then(async () => {
  // CSP: only the app itself. Claude Code runs from the main process, never from the page.
  session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
    cb({
      responseHeaders: {
        ...details.responseHeaders,
        "Content-Security-Policy": [
          "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'" +
            (process.env.ELECTRON_RENDERER_URL ? " 'unsafe-inline' 'unsafe-eval'; connect-src 'self' ws:" : ""),
        ],
      },
    });
  });
  await loadGuide();
  registerIpc();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  installAbort?.abort();
  aiAbort?.abort();
  if (process.platform !== "darwin") app.quit();
});
