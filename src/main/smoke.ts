// Automated UI tour for visual verification (installs nothing).
// Usage: GW_UI_SMOKE=/output/folder npx electron-vite preview
import type { BrowserWindow } from "electron";
import { app } from "electron";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runUiSmoke(win: BrowserWindow, outDir: string): Promise<void> {
  await mkdir(outDir, { recursive: true });
  const js = (code: string) => win.webContents.executeJavaScript(code);
  const click = (text: string) =>
    js(`(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === ${JSON.stringify(text)}); if (!b) return "missing"; b.click(); return b.disabled ? "disabled" : "ok"; })()`);
  const shot = async (name: string) => {
    const img = await win.webContents.capturePage();
    await writeFile(join(outDir, `${name}.png`), img.toPNG());
  };
  const waitFor = async (selector: string, ms = 60_000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await js(`Boolean(document.querySelector(${JSON.stringify(selector)}))`)) return true;
      await sleep(250);
    }
    return false;
  };

  const report: string[] = [];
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
  await click("Ask the AI");
  await waitFor(".ai-panel");
  await sleep(1500);
  await shot("7-ai-panel");
  report.push(`install without review: ${await js(`[...document.querySelectorAll("button")].find(x => x.textContent.trim() === "Install").disabled ? "disabled" : "enabled"`)}`);
  await writeFile(join(outDir, "report.txt"), report.join("\n"));
  app.quit();
}
