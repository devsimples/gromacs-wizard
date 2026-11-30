// Small rules used by the desktop main process.

const MARKER = "# Added by MD Simples (GROMACS)";

/** Shell startup file, relative to the home folder. */
export function profileFileFor(shell: string | undefined): string {
  return shell && /zsh$/.test(shell) ? ".zshrc" : ".bashrc";
}

/** Appends the activation line once, marked with a comment. */
export function appendLineOnce(content: string, line: string): string {
  if (content.split(/\r?\n/).some((l) => l.trim() === line.trim())) return content;
  const base = content.length === 0 || content.endsWith("\n") ? content : `${content}\n`;
  return `${base}\n${MARKER}\n${line}\n`;
}

const ALLOWED_HOSTS = new Set([
  "manual.gromacs.org",
  "www.gromacs.org",
  "gromacs.bioexcel.eu",
  "gitlab.com",
  "developer.nvidia.com",
  "rocm.docs.amd.com",
  "www.intel.com",
  "learn.microsoft.com",
  "console.anthropic.com",
  "devsimples.com.br",
  "www.devsimples.com.br",
  "docs.anthropic.com",
]);

export function isAllowedExternalUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && ALLOWED_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}
