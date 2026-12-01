import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { GiB, machine } from "../../core/testing";
import { type FakeApiOptions, installFakeApi } from "../test/fake-api";
import { App } from "./App";

type User = ReturnType<typeof userEvent.setup>;

const next = () => screen.getByRole("button", { name: "Next" });
const heading = (name: string | RegExp) => screen.findByRole("heading", { level: 1, name });

function setup(opts: FakeApiOptions = {}) {
  const fake = installFakeApi(opts);
  const user = userEvent.setup();
  render(<App />);
  return { ...fake, user };
}

/** Clicks through Welcome and Licenses into the machine check. */
async function toCheck(user: User) {
  await user.click(next());
  await user.click(screen.getByRole("checkbox", { name: /accept the licenses/ }));
  await user.click(next());
  await heading("Machine check");
}

/** Continues from the machine check to Features. */
async function toFeatures(user: User) {
  await toCheck(user);
  await waitFor(() => expect(next()).toBeEnabled());
  await user.click(next());
  await heading("What to install");
}

/** Continues from Features to the plan summary. */
async function toSummary(user: User) {
  await user.click(next());
  await heading("How to install");
  await waitFor(() => expect(next()).toBeEnabled());
  await user.click(next());
  await heading("Plan summary");
}

async function install(user: User) {
  await user.click(await screen.findByRole("checkbox", { name: /reviewed the plan/ }));
  await user.click(screen.getByRole("button", { name: "Install" }));
}

describe("App wizard", () => {
  it("starts on the welcome screen, with Back disabled", async () => {
    setup();
    expect(await heading("Let's install GROMACS")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
  });

  it("loads the published versions on start and offers them for source builds", async () => {
    const { user } = setup({ versions: ["2026.5", "2026.4"] });
    await toFeatures(user);
    await user.click(next());
    const select = await screen.findByRole("combobox", { name: /GROMACS version/ });
    expect(select).toHaveValue("2026.5");
    expect(
      within(select)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["2026.5", "2026.4"]);
  });

  it("cannot leave the licenses screen before they are accepted", async () => {
    const { user } = setup();
    await user.click(next());
    await heading("Licenses");
    expect(next()).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: /accept the licenses/ }));
    expect(next()).toBeEnabled();
  });

  it("scans the machine when the check screen opens and shows the results", async () => {
    const { user, api } = setup();
    await toCheck(user);
    expect(api.probe).toHaveBeenCalledWith({ version: "2026.4" });
    expect(await screen.findByText("AMD Ryzen 9 7950X · 16 cores")).toBeInTheDocument();
    expect(screen.getByText("C++ compiler")).toBeInTheDocument();
    await waitFor(() => expect(next()).toBeEnabled());
  });

  it("blocks the wizard when a check is red", async () => {
    const { user } = setup({ report: machine({ disk: { freeBytes: 1 * GiB } }) });
    await toCheck(user);
    expect(await screen.findByText("Fix the items marked ✖ to continue.")).toBeInTheDocument();
    expect(next()).toBeDisabled();
  });

  it("shows a failed scan once, without retrying by itself, and scans again on request", async () => {
    const { user, api } = setup();
    // A real scan takes seconds; the delay lets React commit the "probing" state between attempts.
    api.probe.mockImplementation(
      () => new Promise((_, reject) => setTimeout(() => reject(new Error("nvidia-smi hung")), 20)),
    );
    await user.click(next());
    await user.click(screen.getByRole("checkbox", { name: /accept the licenses/ }));
    await user.click(next());
    expect(await screen.findByText("nvidia-smi hung")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 200));
    expect(api.probe).toHaveBeenCalledTimes(1);
    expect(next()).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("nvidia-smi hung")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 200));
    expect(api.probe).toHaveBeenCalledTimes(2);
  });

  it("starts the features from the machine's defaults and lets the user change them", async () => {
    const { user } = setup();
    await toFeatures(user);
    const tests = screen.getByRole("checkbox", { name: /regression tests/i });
    expect(tests).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /GPU/ })).toBeDisabled();
    await user.click(tests);
    expect(tests).not.toBeChecked();
  });

  it("recommends a method and lets the user pick another folder", async () => {
    const { user, api } = setup();
    await toFeatures(user);
    await user.click(next());
    await heading("How to install");
    expect(api.recommend).toHaveBeenCalled();
    const source = screen.getByRole("radio", { name: /Build from source/ });
    expect(await within(source.closest("label") as HTMLElement).findByText("Recommended")).toBeInTheDocument();
    expect(source).toBeChecked();
    expect(screen.queryByRole("radio", { name: /Homebrew/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Choose…" }));
    expect(await screen.findByDisplayValue("/data/gromacs")).toBeInTheDocument();
  });

  it("offers Homebrew only on a Mac that has it", async () => {
    const { user } = setup({
      report: machine({ os: { platform: "macos", arch: "arm64" }, packageManagers: { brew: true } }),
    });
    await toFeatures(user);
    await user.click(next());
    expect(await screen.findByRole("radio", { name: /Homebrew/ })).toBeInTheDocument();
  });

  it("does not offer Homebrew on Linux, even when brew is installed", async () => {
    const { user } = setup({ report: machine({ packageManagers: { brew: true } }) });
    await toFeatures(user);
    await user.click(next());
    await screen.findByRole("radio", { name: /conda-forge/ });
    expect(screen.queryByRole("radio", { name: /Homebrew/ })).not.toBeInTheDocument();
  });

  it("keeps advanced options to source builds and clamps the build jobs to the physical cores", async () => {
    const { user, api } = setup();
    await toFeatures(user);
    await user.click(next());
    await heading("How to install");
    await user.click(screen.getByText("Advanced"));
    const jobs = screen.getByRole("spinbutton", { name: /Build jobs/ });
    await user.type(jobs, "99");
    expect(jobs).toHaveValue(16);
    await user.selectOptions(screen.getByRole("combobox", { name: /SIMD/ }), "AVX2_256");
    await user.click(next());
    await heading("Plan summary");
    expect(api.plan).toHaveBeenLastCalledWith(
      expect.objectContaining({ jobs: 16, overrides: { GMX_SIMD: "AVX2_256" } }),
    );

    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(await screen.findByRole("radio", { name: /conda-forge/ }));
    expect(screen.queryByText("Advanced")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: /GROMACS version/ })).toBeDisabled();
  });

  it("builds the plan from the user's choices and cannot install before it is reviewed", async () => {
    const { user, api } = setup();
    await toFeatures(user);
    await toSummary(user);
    expect(api.plan).toHaveBeenCalledWith(
      expect.objectContaining({ version: "2026.4", method: "source", installRoot: "/home/ana/gromacs" }),
    );
    expect(await screen.findByText(/16 parallel build job/)).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Install" });
    expect(button).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: /reviewed the plan/ }));
    expect(button).toBeEnabled();
  });

  it("shows every exact command in the Commands tab", async () => {
    const { user } = setup();
    await toFeatures(user);
    await toSummary(user);
    await user.click(await screen.findByRole("button", { name: "Commands" }));
    expect(screen.getByText(/cmake .*-DCMAKE_INSTALL_PREFIX=/)).toBeInTheDocument();
  });

  it("shows a plan that cannot be built", async () => {
    const { user, api } = setup();
    api.plan.mockRejectedValueOnce(new Error("GMX_SIMD=AVX_512 is not supported by this CPU"));
    await toFeatures(user);
    await user.click(next());
    await heading("How to install");
    await waitFor(() => expect(next()).toBeEnabled());
    await user.click(next());
    expect(await screen.findByText("GMX_SIMD=AVX_512 is not supported by this CPU")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Install" })).toBeDisabled();
  });

  it("installs, follows the runner events and ends on the activation command", async () => {
    let finish: (v: { ok: true }) => void = () => {};
    const { user, api, emitRunner } = setup();
    api.install.mockImplementationOnce(() => new Promise((r) => (finish = r)));
    await toFeatures(user);
    await toSummary(user);
    await install(user);
    await heading("Installing");
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();

    act(() => {
      emitRunner({ type: "stepStart", stepId: "download", label: "Download", index: 0, total: 8 });
      emitRunner({ type: "progress", stepId: "download", fraction: 0.42 });
    });
    expect(screen.getByText("42%")).toBeInTheDocument();
    act(() => {
      emitRunner({ type: "stepDone", stepId: "download", skipped: true });
      emitRunner({ type: "watchdog", action: "pause", freeBytes: 0 });
      emitRunner({ type: "warning", message: "On battery power" });
      emitRunner({ type: "log", stepId: "build", line: "[ 50%] Building CXX object" });
    });
    expect(screen.getByText("already done")).toBeInTheDocument();
    expect(screen.getByText(/the build is paused/)).toBeInTheDocument();
    expect(screen.getByText("! On battery power")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show log" }));
    expect(screen.getByText("[ 50%] Building CXX object")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(api.cancelInstall).toHaveBeenCalled();

    await act(async () => finish({ ok: true }));
    expect(await heading("All good")).toBeInTheDocument();
    expect(screen.getByText(/official regression tests passed/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Finish" }));
    await heading("GROMACS is ready");
    expect(screen.getByText(/source \/home\/ana\/gromacs\/2026.4-cpu\/bin\/GMXRC/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Activate automatically in every terminal" }));
    expect(await screen.findByText("Added to /home/ana/.zshrc. Open a new terminal.")).toBeInTheDocument();
  });

  it("explains a failed installation and lets the user copy a report, retry or change the plan", async () => {
    const { user, api } = setup({
      outcome: {
        ok: false,
        failedStep: "build",
        message: "make exited with code 2",
        excerpt: "error: unknown type name",
        logFile: "/home/ana/.gromacs-wizard/logs/build.log",
      },
    });
    await toFeatures(user);
    await toSummary(user);
    await install(user);
    await heading("The installation failed");
    expect(screen.getByText(/“Build \(16 parallel jobs\)” failed: make exited with code 2/)).toBeInTheDocument();
    expect(screen.getByText("error: unknown type name")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Finish" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Copy report for the forum" }));
    expect(await screen.findByRole("button", { name: "Report copied" })).toBeInTheDocument();
    expect(api.copyReport).toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(api.install).toHaveBeenCalledTimes(2));
    await heading("The installation failed");

    await user.click(screen.getByRole("button", { name: "Change the plan" }));
    expect(await heading("Plan summary")).toBeInTheDocument();
  });

  it("continues a cancelled installation", async () => {
    const { user, api } = setup({ outcome: { ok: false, cancelled: true } });
    await toFeatures(user);
    await toSummary(user);
    await install(user);
    await heading("Installation cancelled");
    api.install.mockResolvedValueOnce({ ok: true });
    await user.click(screen.getByRole("button", { name: "Continue the installation" }));
    expect(await heading("All good")).toBeInTheDocument();
  });
});

describe("App with the assistant", () => {
  async function enableAi(user: User) {
    await user.click(screen.getByRole("checkbox", { name: /Use the AI assistant/ }));
    expect(await screen.findByText(/Using your Claude Code 2.1.300/)).toBeInTheDocument();
  }

  it("hides every assistant entry point until the user opts in", async () => {
    const { user } = setup({ report: machine({ network: { gromacsReachable: false } }) });
    await toCheck(user);
    await screen.findByText("Network");
    expect(screen.queryByRole("button", { name: "Ask the AI" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Why?" })).not.toBeInTheDocument();
  });

  it("says why Claude Code cannot be used and checks again on request", async () => {
    const { user, api } = setup({ aiStatus: { available: false, reason: "Claude Code was not found." } });
    await user.click(screen.getByRole("checkbox", { name: /Use the AI assistant/ }));
    expect(await screen.findByText("Claude Code was not found.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(api.ai.status).toHaveBeenCalledTimes(2));
  });

  it("asks about a check item from the Why? button, only after consent, naming the current screen", async () => {
    const { user, api, emitAi } = setup({ report: machine({ network: { gromacsReachable: false } }) });
    await enableAi(user);
    await toCheck(user);
    await user.click(await screen.findByRole("button", { name: "Why?" }));

    expect(await screen.findByText("Before sending")).toBeInTheDocument();
    expect(api.ai.ask).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Got it, send" }));
    expect(api.ai.ask).toHaveBeenCalledWith('Explain the "Network" check item and what I should do.', "Machine check");
    expect(screen.getByText("Thinking…")).toBeInTheDocument();

    act(() => emitAi({ type: "answer", answer: "The download server could not be reached." }));
    expect(screen.getByText("The download server could not be reached.")).toBeInTheDocument();
  });

  it("applies a validated proposal and returns to the plan summary with it", async () => {
    const { user, api, emitAi } = setup();
    await enableAi(user);
    await toFeatures(user);
    await user.click(screen.getByRole("button", { name: "Ask the AI" }));
    await user.click(screen.getByRole("button", { name: "Got it, send" }));
    await user.type(screen.getByPlaceholderText("Your question…"), "Do I need MPI?");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(api.ai.ask).toHaveBeenCalledWith("Do I need MPI?", "Features");

    act(() =>
      emitAi({
        type: "answer",
        answer: "Only for clusters.",
        proposal: { rationale: "Use thread-MPI on one machine.", features: { mpi: false }, jobs: 4 },
      }),
    );
    await user.click(screen.getByRole("button", { name: "Apply and review the plan" }));
    await heading("Plan summary");
    expect(api.plan).toHaveBeenLastCalledWith(
      expect.objectContaining({ jobs: 4, features: expect.objectContaining({ mpi: false }) }),
    );
  });
});
