import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mergePath } from "./env.js";

describe("mergePath", () => {
  it("appends extra folders that exist and are not already on PATH, keeping the original order first", () => {
    const exists = (p: string) => p !== "/opt/rocm/bin";
    expect(mergePath("/usr/bin:/bin", ["/opt/homebrew/bin", "/usr/bin", "/opt/rocm/bin"], exists)).toBe(
      "/usr/bin:/bin:/opt/homebrew/bin",
    );
  });

  it("never drops a folder that was on PATH and never adds duplicates", () => {
    const dir = fc.constantFrom("/usr/bin", "/bin", "/opt/homebrew/bin", "/usr/local/bin", "/home/u/.local/bin");
    fc.assert(
      fc.property(fc.array(dir), fc.array(dir), (base, extra) => {
        const out = mergePath(base.join(":"), extra, () => true)
          .split(":")
          .filter(Boolean);
        const kept = base.filter(Boolean).every((d) => out.includes(d));
        return kept && new Set(out).size === out.length;
      }),
    );
  });
});

// loginShellEnv and toolEnv against a stand-in login shell. toolEnv is computed once per process,
// so each test loads the module afresh.
describe.runIf(process.platform !== "win32")("login shell environment", () => {
  let root: string;
  let env: typeof import("./env.js");

  function fakeShell(path: string) {
    const shell = join(root, "login-shell");
    writeFileSync(shell, `#!/bin/sh\nprintf '__MDS_BEGIN__%s__MDS_END__' '${path}'\n`);
    chmodSync(shell, 0o755);
    vi.stubEnv("SHELL", shell);
  }

  beforeEach(async () => {
    vi.resetModules();
    env = await import("./env.js");
    root = mkdtempSync(join(tmpdir(), "mds-env-"));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  it("takes PATH from the user's login shell", async () => {
    fakeShell("/custom/bin:/usr/bin");
    expect((await env.loginShellEnv()).PATH).toBe("/custom/bin:/usr/bin");
  });

  it("keeps the inherited environment when the login shell fails", async () => {
    vi.stubEnv("SHELL", join(root, "missing-shell"));
    vi.stubEnv("PATH", "/inherited/bin");
    expect((await env.loginShellEnv()).PATH).toBe("/inherited/bin");
  });

  it("gives tools the login-shell PATH first and the C locale, and asks the shell only once", async () => {
    fakeShell("/custom/bin:/usr/bin");
    const first = await env.toolEnv();
    expect(first.PATH?.startsWith("/custom/bin:/usr/bin")).toBe(true);
    expect(first.LC_ALL).toBe("C");
    fakeShell("/other/bin");
    expect(await env.toolEnv()).toBe(first);
  });
});
