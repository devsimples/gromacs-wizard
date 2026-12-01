import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { commandLine, shellQuote } from "./format.js";

describe("shellQuote", () => {
  it("leaves simple arguments as they are", () => {
    expect(shellQuote("-DGMX_GPU=CUDA")).toBe("-DGMX_GPU=CUDA");
  });

  it("protects spaces and single quotes so the text can be pasted into a terminal", () => {
    expect(shellQuote("/Users/Ana Maria/it's")).toBe(`'/Users/Ana Maria/it'\\''s'`);
  });

  it("produces text that sh reads back as the original argument", () => {
    // Reference: undoing sh-style quoting must give back the original text.
    const unquote = (q: string) => (q.startsWith("'") ? q.slice(1, -1).split("'\\''").join("'") : q);
    fc.assert(fc.property(fc.string(), (s) => unquote(shellQuote(s)) === s));
  });
});

describe("commandLine", () => {
  it("shows the label as a comment and quotes the command when needed", () => {
    expect(
      commandLine({ id: "configure", label: "Configure", command: "cmake", args: ["-S", "/a b"], resumable: true }),
    ).toBe("# Configure\ncmake -S '/a b'");
  });

  it("shows downloads by URL", () => {
    expect(commandLine({ id: "download", label: "Download", url: "https://x/y.tgz", resumable: true })).toBe(
      "# Download\n(download) https://x/y.tgz",
    );
  });
});
