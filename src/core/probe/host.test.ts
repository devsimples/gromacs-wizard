// The host boundary against real processes. WSL is reached only through `wsl.exe`, so a stand-in
// `wsl.exe` on PATH plays a Linux distribution (it answers like WSL does, with UTF-16 listings).
// Commands run with the login-shell PATH, which is computed once per process, so each test loads
// the module afresh and may point SHELL to a stand-in login shell.
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import os, { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const posix = process.platform !== "win32";
let root: string;
let host: typeof import("./host.js");

beforeEach(async () => {
  vi.resetModules();
  host = await import("./host.js");
  root = mkdtempSync(join(tmpdir(), "mds-host-"));
});

/** A login shell that reports this PATH. */
function fakeLoginShell(path: string) {
  const shell = join(root, "login-shell");
  writeFileSync(shell, `#!/bin/sh\nprintf '__MDS_BEGIN__%s__MDS_END__' '${path}'\n`);
  chmodSync(shell, 0o755);
  vi.stubEnv("SHELL", shell);
}

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("hostPlatform", () => {
  it("names the platform the way the rules expect", () => {
    const expected = { darwin: "macos", win32: "windows" }[process.platform as string] ?? "linux";
    expect(host.hostPlatform()).toBe(expected);
  });
});

describe.runIf(posix)("execHost", () => {
  it("returns the exit code and decodes UTF-8 output", async () => {
    const r = await host.execHost("sh", ["-c", "printf 'Intel® Core™ i9'; exit 3"]);
    expect(r).toEqual({ code: 3, stdout: "Intel® Core™ i9" });
  });

  it("runs with the C locale, so tool output is not translated", async () => {
    expect((await host.execHost("sh", ["-c", 'printf "$LC_ALL"'])).stdout).toBe("C");
  });

  it("runs with the login shell's PATH first", async () => {
    fakeLoginShell("/custom/bin:/usr/bin:/bin");
    expect((await host.execHost("sh", ["-c", 'printf "$PATH"'])).stdout).toMatch(/^\/custom\/bin:\/usr\/bin:\/bin/);
  });

  it("runs with an explicit environment when given one", async () => {
    const r = await host.execHost("sh", ["-c", 'printf "$MDS_X"'], { env: { PATH: "/usr/bin:/bin", MDS_X: "1" } });
    expect(r.stdout).toBe("1");
  });

  it("reports a missing program as code 127 instead of throwing", async () => {
    expect(await host.execHost("mds-no-such-program", [])).toEqual({ code: 127, stdout: "" });
  });

  it("stops a command that runs past the timeout", async () => {
    const r = await host.execHost("sleep", ["5"], { timeoutMs: 100 });
    expect(r.code).not.toBe(0);
  });
});

describe("hostProbeDeps", () => {
  it("describes this computer", async () => {
    const d = host.hostProbeDeps();
    expect(d.platform).toBe(host.hostPlatform());
    expect(d.arch).toBe(os.arch());
    expect(d.home).toBe(os.homedir());
    expect(d.totalMem()).toBe(os.totalmem());
  });

  it("measures free disk space from the nearest existing folder", async () => {
    const free = await host.hostProbeDeps().diskFree(join(root, "not", "created", "yet"));
    expect(free).toBeGreaterThan(0);
  });

  it("writes files", async () => {
    const file = join(root, "probe.cpp");
    await host.hostProbeDeps().writeFile(file, "int main() {}\n");
    expect(readFileSync(file, "utf8")).toBe("int main() {}\n");
  });

  it("treats an unreachable server as unreachable instead of throwing", async () => {
    expect(await host.hostProbeDeps().reachable("http://127.0.0.1:9/")).toBe(false);
  });

  it("counts a server that answers as reachable, unless it answers with a server error", async () => {
    const server = createServer((req, res) => {
      res.statusCode = req.url === "/down" ? 503 : 404;
      res.end();
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as AddressInfo;
    try {
      expect(await host.hostProbeDeps().reachable(`http://127.0.0.1:${port}/missing`)).toBe(true);
      expect(await host.hostProbeDeps().reachable(`http://127.0.0.1:${port}/down`)).toBe(false);
    } finally {
      server.close();
    }
  });
});

describe("availableMemory", () => {
  it("returns a positive amount no larger than the total", async () => {
    const free = await host.availableMemory();
    expect(free).toBeGreaterThan(0);
    expect(free).toBeLessThanOrEqual(os.totalmem());
  });
});

describe.runIf(posix)("WSL through wsl.exe", () => {
  /** Stand-in `wsl.exe`: `-l -q` lists distros in UTF-16LE; `-d <distro> --exec cmd...` answers per command. */
  function fakeWsl(opts: { arch?: string; failList?: boolean } = {}) {
    const bin = join(root, "bin");
    mkdirSync(bin);
    const script = `#!/bin/sh
if [ "$1" = "-l" ]; then
  ${opts.failList ? "echo 'Windows Subsystem for Linux has no installed distributions.'; exit 1" : "printf 'U\\0b\\0u\\0n\\0t\\0u\\0\\r\\0\\n\\0d\\0o\\0c\\0k\\0e\\0r\\0\\r\\0\\n\\0'"}
  exit 0
fi
echo "$*" >> "${join(root, "wsl.log")}"
shift 3
case "$1" in
  uname) echo "${opts.arch ?? "x86_64"}" ;;
  cat) echo "MemTotal:       16384000 kB" ;;
  df) printf 'Filesystem 1024-blocks Used Available Capacity Mounted on\\n/dev/sdc 1000000 1000 523000 1%% /\\n' ;;
  sh) if [ "$3" = 'echo $HOME' ]; then echo /home/wsluser; else exec sh -c "$3"; fi ;;
esac
`;
    writeFileSync(join(bin, "wsl.exe"), script);
    chmodSync(join(bin, "wsl.exe"), 0o755);
    vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
    fakeLoginShell(`${bin}:/usr/bin:/bin`);
  }

  const calls = () => readFileSync(join(root, "wsl.log"), "utf8").trim().split("\n");

  it("lists the distributions from wsl.exe's UTF-16 output", async () => {
    fakeWsl();
    expect(await host.listWslDistros()).toEqual(["Ubuntu", "docker"]);
  });

  it("lists no distributions when wsl.exe fails", async () => {
    fakeWsl({ failList: true });
    expect(await host.listWslDistros()).toEqual([]);
  });

  it("probes inside the distribution: its home, architecture, memory and disk", async () => {
    fakeWsl({ arch: "aarch64" });
    const d = await host.wslProbeDeps("Ubuntu", ["Ubuntu", "docker"]);
    expect(d).toMatchObject({ platform: "linux", arch: "arm64", home: "/home/wsluser", tmpDir: "/tmp" });
    expect(d.wsl).toEqual({ available: true, distros: ["Ubuntu", "docker"] });
    expect(d.totalMem()).toBe(16384000 * 1024);
    expect(await d.diskFree("/home/wsluser/gromacs")).toBe(523000 * 1024);
    expect(calls()).toContain("-d Ubuntu --exec df -Pk /home/wsluser");
    expect(calls().every((c) => c.startsWith("-d Ubuntu --exec "))).toBe(true);
  });

  it("reports x64 for other architectures", async () => {
    fakeWsl({ arch: "x86_64" });
    expect((await host.wslProbeDeps("Ubuntu", ["Ubuntu"])).arch).toBe("x64");
  });

  it("writes files inside the distribution, and quotes cannot break out of the path", async () => {
    fakeWsl();
    const d = await host.wslProbeDeps("Ubuntu", ["Ubuntu"]);
    const file = join(root, "probe.cpp");
    await d.writeFile(file, "int main() { return 0; }\n");
    expect(readFileSync(file, "utf8")).toBe("int main() { return 0; }\n");

    const pwned = join(root, "pwned");
    await d.writeFile(`${join(root, "a")}'; touch '${pwned}`, "x\n");
    expect(() => readFileSync(pwned)).toThrow();
  });
});
