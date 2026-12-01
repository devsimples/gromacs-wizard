import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { installFakeApi } from "../test/fake-api";
import { AiPanel } from "./AiPanel";

function setup(props: { pendingQuestion?: string; consented?: boolean } = {}) {
  if (props.consented) localStorage.setItem("gromacs-wizard-ai-consent", "yes");
  const fake = installFakeApi();
  const handlers = { onConsumed: vi.fn(), onApply: vi.fn(), onClose: vi.fn() };
  const user = userEvent.setup();
  render(<AiPanel screen="Summary" pendingQuestion={props.pendingQuestion} {...handlers} />);
  return { ...fake, ...handlers, user };
}

async function ask(user: ReturnType<typeof userEvent.setup>, q: string) {
  await user.type(screen.getByPlaceholderText("Your question…"), q);
  await user.click(screen.getByRole("button", { name: "Send" }));
}

describe("AiPanel", () => {
  it("holds a typed question until the user consents, then sends it and remembers the consent", async () => {
    const { user, api } = setup();
    await ask(user, "Is CUDA needed?");
    expect(api.ai.ask).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Got it, send" }));
    expect(api.ai.ask).toHaveBeenCalledWith("Is CUDA needed?", "Summary");
    expect(localStorage.getItem("gromacs-wizard-ai-consent")).toBe("yes");
    expect(screen.queryByText("Before sending")).not.toBeInTheDocument();
  });

  it("does not ask for consent again once given", async () => {
    const { user, api } = setup({ consented: true });
    expect(screen.queryByText("Before sending")).not.toBeInTheDocument();
    await ask(user, "Hi");
    expect(api.ai.ask).toHaveBeenCalledWith("Hi", "Summary");
  });

  it("sends a question handed over by the wizard and reports it as consumed", async () => {
    const { api, onConsumed } = setup({ consented: true, pendingQuestion: "Review this plan" });
    expect(api.ai.ask).toHaveBeenCalledWith("Review this plan", "Summary");
    expect(onConsumed).toHaveBeenCalled();
  });

  it("blocks new questions while waiting for an answer", async () => {
    const { user, api, emitAi } = setup({ consented: true });
    await ask(user, "First");
    expect(screen.getByPlaceholderText("Your question…")).toBeDisabled();
    act(() => emitAi({ type: "answer", answer: "Done." }));
    expect(screen.getByPlaceholderText("Your question…")).toBeEnabled();
    expect(api.ai.ask).toHaveBeenCalledTimes(1);
  });

  it("shows errors and discarded suggestions", async () => {
    const { user, emitAi } = setup({ consented: true });
    await ask(user, "First");
    act(() => emitAi({ type: "error", message: "Not logged in. Run claude to log in." }));
    expect(screen.getByText("Not logged in. Run claude to log in.")).toBeInTheDocument();
    await ask(user, "Second");
    act(() => emitAi({ type: "answer", answer: "Try this.", rejected: ["GMX_FOO is not an allowed option."] }));
    expect(screen.getByText(/was discarded .*GMX_FOO is not an allowed option\./)).toBeInTheDocument();
  });

  it("ignores events that arrive with no question pending", () => {
    const { emitAi } = setup({ consented: true });
    act(() => emitAi({ type: "answer", answer: "Stray answer" }));
    expect(screen.queryByText("Stray answer")).not.toBeInTheDocument();
  });

  it("hands a proposal to the wizard when applied", async () => {
    const { user, emitAi, onApply } = setup({ consented: true });
    await ask(user, "Faster?");
    const proposal = { rationale: "Use more jobs.", jobs: 8 };
    act(() => emitAi({ type: "answer", answer: "Yes.", proposal }));
    await user.click(screen.getByRole("button", { name: "Apply and review the plan" }));
    expect(onApply).toHaveBeenCalledWith(proposal);
  });

  it("starts a new conversation and closes", async () => {
    const { user, api, emitAi, onClose } = setup({ consented: true });
    await ask(user, "Q");
    act(() => emitAi({ type: "answer", answer: "A." }));
    await user.click(screen.getByRole("button", { name: "New conversation" }));
    expect(api.ai.reset).toHaveBeenCalled();
    expect(screen.queryByText("A.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
  });
});
