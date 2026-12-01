import { describe, expect, it } from "vitest";
import { condaPlatform, parseMd5FromDownloadPage, parseReleaseTags, sourceTarballUrl } from "./releases.js";

describe("parseReleaseTags", () => {
  it("lists stable versions only, newest first", () => {
    const json = JSON.stringify([
      { name: "v2026.4" },
      { name: "v2027-beta" },
      { name: "v2026.10" },
      { name: "v2026-rc" },
      { name: "v2025.5" },
      { name: "release-2026" },
      { name: "v2026.0" },
    ]);
    expect(parseReleaseTags(json)).toEqual(["2026.10", "2026.4", "2026.0", "2025.5"]);
  });
});

describe("parseMd5FromDownloadPage", () => {
  it("reads the source md5 from the manual's download page", () => {
    const html = `<h2>Source code</h2><ul><li><a href="https://ftp.gromacs.org/gromacs/gromacs-2026.4.tar.gz">gromacs-2026.4.tar.gz</a></li>
<li>(md5sum fbe7d5071dee17e3f448502b1fd30d55)</li></ul><h2>Regression tests</h2>
<ul><li><a href="https://ftp.gromacs.org/regressiontests/regressiontests-2026.4.tar.gz">x</a></li><li>(md5sum 7098c9e520c3ba3654a7bb5cc4e8adf5)</li></ul>`;
    expect(parseMd5FromDownloadPage(html)).toBe("fbe7d5071dee17e3f448502b1fd30d55");
  });
});

describe("sourceTarballUrl", () => {
  it("points to the official server over HTTPS", () => {
    expect(sourceTarballUrl("2026.4")).toBe("https://ftp.gromacs.org/gromacs/gromacs-2026.4.tar.gz");
  });
});

describe("condaPlatform", () => {
  it("maps OS and architecture to the conda-forge platform", () => {
    expect([
      condaPlatform("linux", "x64"),
      condaPlatform("linux", "arm64"),
      condaPlatform("macos", "arm64"),
      condaPlatform("macos", "x64"),
    ]).toEqual(["linux-64", "linux-aarch64", "osx-arm64", "osx-64"]);
  });
});
