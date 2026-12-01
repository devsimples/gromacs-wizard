// detectLocalClaude against real processes: a stand-in login shell reports PATH, and a stand-in
// `claude` answers --version. HOME points to an empty folder so the user's real Claude Code is not found.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { detectLocalClaude, loginShellEnv, MIN_CLAUDE_VERSION } from "./detect.js";

const posix = process.platform !== "win32";
const systemClaude = ["/opt/homebrew/bin/claude", "/usr/local/bin/claude"].some((p) => existsSync(p));

let root: string;
let bin: string;

function script(path: string, body: string) {
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
}

/** A login shell whose PATH is the stand-in bin folder plus the system folders. */
function fakeShell(path = `${bin}:/usr/bin:/bin`) {
  const shell = join(root, "login-shell");
  script(shell, `printf '__MDS_BEGIN__%s__MDS_END__' '${path}'`);
  vi.stubEnv("SHELL", shell);
}

function fakeClaude(versionOutput: string, exitCode = 0) {
  script(join(bin, "claude"), `echo '${versionOutput}'\nexit ${exitCode}`);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "mds-detect-"));
  bin = join(root, "bin");
  mkdirSync(bin);
  mkdirSync(join(root, "home"));
  vi.stubEnv("HOME", join(root, "home"));
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe.runIf(posix)("loginShellEnv", () => {
  it("takes PATH from the user's login shell", async () => {
    fakeShell("/custom/bin:/usr/bin");
    expect((await loginShellEnv()).PATH).toBe("/custom/bin:/usr/bin");
  });

  it("keeps the inherited environment when the login shell fails", async () => {
    vi.stubEnv("SHELL", join(root, "missing-shell"));
    vi.stubEnv("PATH", "/inherited/bin");
    expect((await loginShellEnv()).PATH).toBe("/inherited/bin");
  });
});

describe.runIf(posix)("detectLocalClaude", () => {
  it("finds a supported Claude Code on the login shell PATH", async () => {
    fakeShell();
    fakeClaude("2.1.300 (Claude Code)");
    const r = await detectLocalClaude();
    expect(r).toMatchObject({ found: true, path: join(bin, "claude"), version: "2.1.300" });
    expect(r.found && r.env.PATH).toBe(`${bin}:/usr/bin:/bin`);
  });

  it("finds Claude Code in ~/.local/bin when the PATH does not include it", async () => {
    fakeShell("/usr/bin:/bin");
    const local = join(root, "home", ".local", "bin");
    mkdirSync(local, { recursive: true });
    script(join(local, "claude"), "echo '2.1.300 (Claude Code)'");
    expect(await detectLocalClaude()).toMatchObject({ found: true, path: join(local, "claude") });
  });

  it("rejects a version older than the minimum and says how to update", async () => {
    fakeShell();
    fakeClaude("2.0.1 (Claude Code)");
    const r = await detectLocalClaude();
    expect(r).toEqual({ found: false, reason: expect.stringContaining(`version ${MIN_CLAUDE_VERSION} or newer`) });
    expect(!r.found && r.reason).toContain("claude update");
  });

  it("reports an unreadable version", async () => {
    fakeShell();
    fakeClaude("Claude Code (dev build)");
    expect(await detectLocalClaude()).toEqual({
      found: false,
      reason: expect.stringMatching(/Could not read the Claude Code version/),
    });
  });

  it("reports a Claude Code that fails to start, with the first line of the error", async () => {
    fakeShell();
    fakeClaude("boom", 3);
    const r = await detectLocalClaude();
    expect(r).toEqual({ found: false, reason: expect.stringMatching(/--version failed: Command failed/) });
    expect(!r.found && r.reason).not.toContain("\n");
  });

  it.skipIf(systemClaude)("explains where to get Claude Code when it is not installed", async () => {
    fakeShell("/usr/bin:/bin");
    expect(await detectLocalClaude()).toEqual({ found: false, reason: expect.stringContaining("claude.com/code") });
  });
});
