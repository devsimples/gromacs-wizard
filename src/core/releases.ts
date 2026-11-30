import type { Platform } from "./types.js";
import { compareVersions } from "./version.js";

/** Public tags API of the official repository. */
export const TAGS_URL =
  "https://gitlab.com/api/v4/projects/gromacs%2Fgromacs/repository/tags?per_page=100&search=%5Ev20";

/** Latest known stable version, used when the online list is unavailable. */
export const FALLBACK_VERSION = "2026.4";

/**
 * md5 sums published at manual.gromacs.org/<version>/download.html.
 * GROMACS does not publish sha256. For versions not in this table, the runner reads the page.
 */
export const KNOWN_MD5: Record<string, string> = {
  "2026.4": "fbe7d5071dee17e3f448502b1fd30d55",
};

export function sourceTarballUrl(version: string): string {
  return `https://ftp.gromacs.org/gromacs/gromacs-${version}.tar.gz`;
}

export function downloadPageUrl(version: string): string {
  return `https://manual.gromacs.org/${version}/download.html`;
}

/** Tag names `vYYYY` or `vYYYY.N`, without beta/rc, newest first. */
export function parseReleaseTags(json: string): string[] {
  const tags = JSON.parse(json) as Array<{ name: string }>;
  return tags
    .map((t) => t.name.match(/^v(\d{4}(?:\.\d+)?)$/)?.[1])
    .filter((v): v is string => Boolean(v))
    .sort((a, b) => compareVersions(b, a));
}

/** First md5 on the download page, which is the source tarball one. */
export function parseMd5FromDownloadPage(html: string): string | undefined {
  return html.match(/md5sum\s+([0-9a-f]{32})/i)?.[1];
}

export function condaPlatform(platform: Platform, arch: string): string {
  const os = platform === "macos" ? "osx" : "linux";
  if (arch === "arm64") return os === "osx" ? "osx-arm64" : "linux-aarch64";
  if (arch === "ppc64") return "linux-ppc64le";
  return `${os}-64`;
}

export function micromambaUrl(platform: Platform, arch: string): string {
  return `https://micro.mamba.pm/api/micromamba/${condaPlatform(platform, arch)}/latest`;
}
