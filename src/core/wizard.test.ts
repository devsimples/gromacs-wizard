import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProbeDeps } from "./probe/collect.js";
import type { RunContext } from "./runner/run-plan.js";

// The host module is the boundary with the operating system (processes, WSL, disks, network).
const host = vi.hoisted(() => ({
  platform: "linux" as "linux" | "macos" | "windows",
  distros: [] as string[],
  deps: undefined as unknown as ProbeDeps,
  wslDeps: vi.fn(),
}));
vi.mock("./probe/host.js", () => ({
  hostPlatform: () => host.platform,
  hostProbeDeps: () => host.deps,
  listWslDistros: async () => host.distros,
  wslProbeDeps: host.wslDeps,
  availableMemory: async () => 8 * 1024 ** 3,
}));

// The login-shell environment comes from running the user's shell.
vi.mock("./probe/env.js", () => ({ toolEnv: async () => ({ PATH: "/login/shell/bin", LC_ALL: "C" }) }));

// The runner spawns real processes; here only what the wizard hands to it matters.
const runner = vi.hoisted(() => ({ ctx: undefined as RunContext | undefined }));
vi.mock("./runner/run-plan.js", () => ({
  runPlan: vi.fn(async (_plan: unknown, ctx: RunContext) => {
    runner.ctx = ctx;
    return { ok: true };
  }),
}));

const { fetchVersions, install, makePlan, probeSession } = await import("./wizard.js");

const GiB = 1024 ** 3;

function fakeDeps(home: string, over: Partial<ProbeDeps> = {}): ProbeDeps {
  const answers: Record<string, string> = {
    "cat /proc/cpuinfo":
      "processor\t: 0\nvendor_id\t: AuthenticAMD\nmodel name\t: AMD EPYC\nphysical id\t: 0\ncore id\t\t: 0\nflags\t\t: sse2 avx avx2 fma\n",
    "cat /proc/meminfo": "MemTotal: 33554432 kB\nMemAvailable: 16777216 kB\n",
    "cat /etc/os-release": 'PRETTY_NAME="Ubuntu 24.04.1 LTS"\n',
    "gcc --version": "gcc (Ubuntu 13.2.0-23ubuntu4) 13.2.0\n",
    "cmake --version": "cmake version 3.28.3\n",
    "make --version": "GNU Make 4.3\n",
  };
  return {
    platform: "linux",
    arch: "x64",
    exec: async (cmd, args) => {
      const out = answers[[cmd, ...args].join(" ")];
      return out === undefined ? { code: 127, stdout: "" } : { code: 0, stdout: out };
    },
    totalMem: () => 32 * GiB,
    diskFree: async () => 200 * GiB,
    reachable: async () => true,
    writeFile: async () => {},
    tmpDir: "/tmp",
    home,
    ...over,
  };
}

beforeEach(() => {
  host.platform = "linux";
  host.distros = [];
  host.deps = fakeDeps("/home/ana");
  host.wslDeps.mockReset();
  runner.ctx = undefined;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("probeSession", () => {
  it("checks the local machine and puts the folders in the user's home", async () => {
    const s = await probeSession();
    expect(s.target).toEqual({ kind: "host" });
    expect(s.version).toBe("2026.4");
    expect(s.paths).toEqual({
      installRoot: expect.stringMatching(/\/gromacs$/),
      workRoot: expect.stringMatching(/\/\.gromacs-wizard$/),
    });
    expect(s.report.cpu.model).toBe("AMD EPYC");
    expect(s.checks.length).toBeGreaterThan(0);
    expect(s.recommendation.method).toBeDefined();
  });

  it("uses the folders and version the user chose", async () => {
    const s = await probeSession({ version: "2026.3", installRoot: "/data/gmx", workRoot: "/scratch/gw" });
    expect(s.version).toBe("2026.3");
    expect(s.req.version).toBe("2026.3");
    expect(s.paths).toEqual({ installRoot: "/data/gmx", workRoot: "/scratch/gw" });
  });

  it("on Windows, probes the first WSL distribution that is not Docker's, with its Linux home", async () => {
    host.platform = "windows";
    host.distros = ["docker-desktop", "Ubuntu-24.04"];
    host.wslDeps.mockResolvedValue(fakeDeps("/home/ana", { wsl: { available: true, distros: host.distros } }));
    const s = await probeSession();
    expect(host.wslDeps).toHaveBeenCalledWith("Ubuntu-24.04", ["docker-desktop", "Ubuntu-24.04"]);
    expect(s.target).toEqual({ kind: "wsl", distro: "Ubuntu-24.04" });
    expect(s.paths).toEqual({ installRoot: "/home/ana/gromacs", workRoot: "/home/ana/.gromacs-wizard" });
  });

  it("on Windows without WSL, describes Windows itself so the check blocks", async () => {
    host.platform = "windows";
    host.distros = ["docker-desktop"];
    const s = await probeSession();
    expect(host.wslDeps).not.toHaveBeenCalled();
    expect(s.target).toEqual({ kind: "host" });
    expect(s.report.os).toMatchObject({ platform: "windows", wsl: { available: false, distros: ["docker-desktop"] } });
    expect(s.checks.find((c) => c.id === "wsl")?.level).toBe("red");
  });
});

describe("makePlan", () => {
  it("plans for the session's version unless another is chosen", async () => {
    const s = await probeSession();
    expect(makePlan(s, { features: s.defaults, method: "source" }).version).toBe("2026.4");
    expect(makePlan(s, { features: s.defaults, method: "source", version: "2026.3" }).version).toBe("2026.3");
  });

  it("runs every command through wsl.exe when the target is a WSL distribution", async () => {
    const s = { ...(await probeSession()), target: { kind: "wsl", distro: "Ubuntu" } as const };
    const plan = makePlan(s, { features: s.defaults, method: "source" });
    const commands = plan.steps.filter((st) => st.command).map((st) => [st.command, ...(st.args ?? []).slice(0, 2)]);
    expect(commands.length).toBeGreaterThan(0);
    for (const c of commands) expect(c).toEqual(["wsl.exe", "-d", "Ubuntu"]);
  });
});

describe("install", () => {
  it("works in the session's folder on the host", async () => {
    const s = await probeSession({ workRoot: "/home/ana/.gromacs-wizard" });
    const plan = makePlan(s, { features: s.defaults, method: "source" });
    const onEvent = vi.fn();
    expect(await install(plan, s, { onEvent })).toEqual({ ok: true });
    expect(runner.ctx?.workRoot).toBe("/home/ana/.gromacs-wizard");
    expect(runner.ctx?.onEvent).toBe(onEvent);
    expect(runner.ctx?.signal).toBeUndefined();
    expect(await runner.ctx?.deps.availableMemory()).toBe(8 * GiB);
    // The same environment the machine check used, so the tools it found can be started.
    expect(runner.ctx?.deps.env).toEqual({ PATH: "/login/shell/bin", LC_ALL: "C" });
  });

  it("reaches a WSL working folder through its Windows UNC path and passes the abort signal", async () => {
    const base = await probeSession({ workRoot: "/home/ana/.gromacs-wizard" });
    const s = { ...base, target: { kind: "wsl", distro: "Ubuntu" } as const };
    const ac = new AbortController();
    await install(makePlan(s, { features: s.defaults, method: "source" }), s, { onEvent: () => {}, signal: ac.signal });
    expect(runner.ctx?.workRoot).toBe("\\\\wsl.localhost\\Ubuntu\\home\\ana\\.gromacs-wizard");
    expect(runner.ctx?.signal).toBe(ac.signal);
  });
});

describe("fetchVersions", () => {
  it("lists the published stable versions", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify([{ name: "v2026.5" }, { name: "v2026.4" }]))),
    );
    expect(await fetchVersions()).toEqual(["2026.5", "2026.4"]);
  });

  it.each([
    ["the network fails", async () => Promise.reject(new TypeError("fetch failed"))],
    ["the server answers with an error", async () => new Response('[{"name":"v2020.1"}]', { status: 503 })],
    ["no stable tag is published", async () => new Response("[]")],
    ["the answer is not JSON", async () => new Response("<html>")],
  ])("falls back to the known version when %s", async (_why, impl) => {
    vi.stubGlobal("fetch", vi.fn(impl));
    expect(await fetchVersions()).toEqual(["2026.4"]);
  });
});
