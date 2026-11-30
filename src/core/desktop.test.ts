import { describe, expect, it } from "vitest";
import { appendLineOnce, isAllowedExternalUrl, profileFileFor } from "./desktop.js";

describe("profileFileFor", () => {
  it("uses the user's shell startup file", () => {
    expect(profileFileFor("/bin/zsh")).toBe(".zshrc");
    expect(profileFileFor("/usr/bin/bash")).toBe(".bashrc");
  });
  it("falls back to .bashrc when the shell is unknown", () => {
    expect(profileFileFor(undefined)).toBe(".bashrc");
  });
});

describe("appendLineOnce", () => {
  const line = "source /home/ana/gromacs/2026.4-cpu/bin/GMXRC";

  it("appends the line with an identifying comment", () => {
    expect(appendLineOnce("export A=1\n", line)).toBe(`export A=1\n\n# Added by MD Simples (GROMACS)\n${line}\n`);
  });

  it("does not duplicate the line if it is already there", () => {
    const once = appendLineOnce("", line);
    expect(appendLineOnce(once, line)).toBe(once);
  });
});

describe("isAllowedExternalUrl", () => {
  it("only opens HTTPS links to known domains", () => {
    expect(isAllowedExternalUrl("https://manual.gromacs.org/current/install-guide/index.html")).toBe(true);
    expect(isAllowedExternalUrl("https://gromacs.bioexcel.eu/c/gromacs-user-forum/5")).toBe(true);
    expect(isAllowedExternalUrl("https://console.anthropic.com/settings/keys")).toBe(true);
    expect(isAllowedExternalUrl("https://devsimples.com.br/")).toBe(true);
    expect(isAllowedExternalUrl("http://manual.gromacs.org/")).toBe(false);
    expect(isAllowedExternalUrl("https://evil.example.com/manual.gromacs.org")).toBe(false);
    expect(isAllowedExternalUrl("file:///etc/passwd")).toBe(false);
  });
});
