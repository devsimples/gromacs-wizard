// Automated UI tour for visual verification and README screenshots.
//
//   GW_UI_SMOKE=/output/folder npx electron-vite preview
//
// Optional, slower parts:
//   GW_UI_SMOKE_AI=1       asks the assistant one real question through the local Claude Code
//   GW_UI_SMOKE_INSTALL=1  runs a real installation to the end (set GW_INSTALL_ROOT and
//                          GW_WORK_ROOT to throwaway folders first)

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BrowserWindow } from "electron";
import { app } from "electron";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runUiSmoke(win: BrowserWindow, outDir: string): Promise<void> {
  try {
    await tour(win, outDir);
  } catch (err) {
    await writeFile(join(outDir, "error.txt"), err instanceof Error ? (err.stack ?? err.message) : String(err));
  } finally {
    app.quit();
  }
}

async function tour(win: BrowserWindow, outDir: string): Promise<void> {
  await mkdir(outDir, { recursive: true });
  const report: string[] = [];
  const save = () => writeFile(join(outDir, "report.txt"), report.join("\n"));
  // Keep the renderer console and crashes, so a blank screen can be explained.
  const consoleLines: string[] = [];
  win.webContents.on("console-message", (e) => consoleLines.push(`[${e.level}] ${e.message}`));
  win.webContents.on("render-process-gone", (_e, d) => consoleLines.push(`[gone] ${d.reason}`));
  const saveConsole = () => writeFile(join(outDir, "console.txt"), consoleLines.join("\n"));
  const js = (code: string) => win.webContents.executeJavaScript(code);
  const click = (text: string) =>
    js(
      `(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === ${JSON.stringify(text)}); if (!b) return "missing"; b.click(); return b.disabled ? "disabled" : "ok"; })()`,
    );
  const shot = async (name: string) => {
    const img = await win.webContents.capturePage();
    await writeFile(join(outDir, `${name}.png`), img.toPNG());
    report.push(`shot: ${name}`);
    await save();
    await saveConsole();
  };
  const waitFor = async (selector: string, ms = 60_000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await js(`Boolean(document.querySelector(${JSON.stringify(selector)}))`)) return true;
      await sleep(250);
    }
    return false;
  };

  await waitFor(".welcome");
  await sleep(500);
  await shot("1-welcome");
  await js(`document.querySelector(".switch input").click()`);
  await waitFor(".claude-ok, .claude-missing", 30_000);
  await sleep(300);
  await shot("1b-ai-on");
  report.push(`local claude found: ${await js(`Boolean(document.querySelector(".claude-ok"))`)}`);
  report.push(`next(1): ${await click("Next")}`);
  await sleep(300);
  report.push(`next without accepting licenses: ${await click("Next")}`);
  await js(`document.querySelector(".check input").click()`);
  await sleep(200);
  await shot("2-licenses");
  report.push(`next(2): ${await click("Next")}`);
  report.push(`check loaded: ${await waitFor(".checks")}`);
  await sleep(400);
  await shot("3-machine-check");
  report.push(`next(3): ${await click("Next")}`);
  await waitFor(".features");
  await sleep(300);
  await shot("4-features");
  report.push(`next(4): ${await click("Next")}`);
  await waitFor(".methods");
  await sleep(1500);
  await shot("5-method");
  // Force "build from source" to see the full plan.
  await js(`[...document.querySelectorAll(".method")][0].click()`);
  await sleep(300);
  report.push(`next(5): ${await click("Next")}`);
  report.push(`plan loaded: ${await waitFor(".plan-steps")}`);
  await sleep(400);
  await shot("6-summary");
  await click("Commands");
  await sleep(300);
  await shot("6b-commands");
  await click("Summary");
  report.push(
    `install without review: ${await js(`[...document.querySelectorAll("button")].find(x => x.textContent.trim() === "Install").disabled ? "disabled" : "enabled"`)}`,
  );

  // Start from "no consent yet", so the tour also covers the first-question path.
  await js(`localStorage.removeItem("gromacs-wizard-ai-consent")`);
  await click("Ask the AI");
  await waitFor(".ai-panel");
  await sleep(1500);
  await shot("7-ai-panel");

  if (process.env.GW_UI_SMOKE_AI) {
    const question = "Is this plan right for my Mac? Answer in three short sentences.";
    await js(`(() => {
      const input = document.querySelector(".ask input");
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(input, ${JSON.stringify(question)});
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await sleep(200);
    await js(`document.querySelector(".ask").requestSubmit()`);
    await sleep(300);
    if (await js(`Boolean(document.querySelector(".consent"))`)) await click("Got it, send");
    const answered = await waitFor(".msg.assistant p:not(.muted), .msg.assistant .reason", 180_000);
    const failed = await js(`Boolean(document.querySelector(".msg.assistant .reason"))`);
    report.push(`assistant answered: ${answered && !failed}`);
    await sleep(500);
    await shot("8-assistant-answer");
  }
  await click("Close assistant");
  await sleep(300);

  if (process.env.GW_UI_SMOKE_INSTALL) {
    await js(`[...document.querySelectorAll(".check input")].at(-1).click()`);
    await sleep(200);
    report.push(`install: ${await click("Install")}`);
    await save();
    await waitFor(".run-steps li.running", 60_000);
    await click("Show log");
    // Wait until the compile step runs, so the screenshot shows real progress.
    const t0 = Date.now();
    while (Date.now() - t0 < 30 * 60_000) {
      const running = String(await js(`document.querySelector(".run-steps li.running")?.textContent ?? ""`));
      if (running.includes("Build (")) break;
      if (!(await js(`Boolean(document.querySelector(".run-steps"))`))) break;
      await sleep(2000);
    }
    await sleep(20_000);
    await shot("9-installing");
    const t1 = Date.now();
    while (Date.now() - t1 < 2 * 60 * 60_000 && (await js(`Boolean(document.querySelector(".run-steps"))`)))
      await sleep(5000);
    const title = await js(`document.querySelector("h1")?.textContent ?? ""`);
    report.push(`install result screen: ${title}`);
    await sleep(500);
    await shot("10-tests");
    if (await js(`Boolean(document.querySelector(".success"))`)) {
      await click("Finish");
      await waitFor(".commands");
      await sleep(400);
      await shot("11-done");
    }
  }

  await save();
  await saveConsole();
}
