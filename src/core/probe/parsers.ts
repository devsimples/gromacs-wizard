// Pure parsers for system command output. No I/O: testable with sample text.
import type { CpuVendor, Gpu, GpuVendor } from "../types.js";

const MIB = 1024 ** 2;

/** `nvidia-smi --query-gpu=name,memory.total,driver_version,compute_cap --format=csv,noheader,nounits` */
export function parseNvidiaSmi(out: string): Gpu[] {
  return lines(out).map((line) => {
    const [model = "", mem, driver, cc] = line.split(",").map((s) => s.trim());
    const gpu: Gpu = { vendor: "nvidia", model };
    const mib = Number(mem);
    if (Number.isFinite(mib) && mib > 0) gpu.vramBytes = mib * MIB;
    if (driver) gpu.driver = driver;
    if (cc && /^\d+\.\d+$/.test(cc)) gpu.computeCapability = cc;
    return gpu;
  });
}

export interface CompilerVersion {
  kind: "gcc" | "clang" | "apple-clang";
  version: string;
}

/** Output of `gcc --version`, `g++ --version`, `clang --version`, etc. */
export function parseCompilerVersion(out: string): CompilerVersion | undefined {
  const apple = out.match(/Apple clang version (\d+(?:\.\d+)*)/);
  if (apple?.[1]) return { kind: "apple-clang", version: apple[1] };
  const clang = out.match(/clang version (\d+(?:\.\d+)*)/);
  if (clang?.[1]) return { kind: "clang", version: clang[1] };
  const first = out.split("\n")[0] ?? "";
  const gcc = first.match(/(?:gcc|g\+\+|GCC).*?(\d+\.\d+(?:\.\d+)?)\s*$/);
  if (gcc?.[1]) return { kind: "gcc", version: gcc[1] };
  return undefined;
}

export function parseCmakeVersion(out: string): string | undefined {
  return out.match(/cmake version (\d+(?:\.\d+)*)/)?.[1];
}

export function parseNvccVersion(out: string): string | undefined {
  return out.match(/release (\d+\.\d+)/)?.[1];
}

export interface CpuInfo {
  model: string;
  vendor: CpuVendor;
  flags: string[];
  physicalCores: number;
  logicalCores: number;
}

/** Contents of /proc/cpuinfo (x86 and ARM). */
export function parseCpuinfo(text: string): CpuInfo {
  const blocks = text.split(/\n\s*\n/).filter((b) => /^processor\s*:/m.test(b));
  const field = (b: string, name: string) => b.match(new RegExp(`^${name}\\s*:\\s*(.*)$`, "m"))?.[1]?.trim();
  const first = blocks[0] ?? "";
  const vendorId = field(first, "vendor_id") ?? field(first, "CPU implementer") ?? "";
  const flagText = field(first, "flags") ?? field(first, "Features") ?? "";
  const cores = new Set(
    blocks.map((b) => `${field(b, "physical id") ?? "0"}:${field(b, "core id") ?? field(b, "processor")}`),
  );
  return {
    model: field(first, "model name") ?? field(first, "Model") ?? "unknown",
    vendor: cpuVendorFrom(vendorId),
    flags: flagText.split(/\s+/).filter(Boolean),
    physicalCores: cores.size,
    logicalCores: blocks.length,
  };
}

export function cpuVendorFrom(id: string): CpuVendor {
  if (/GenuineIntel|Intel/i.test(id)) return "intel";
  if (/AuthenticAMD|AMD|HygonGenuine/i.test(id)) return "amd";
  if (/Apple/i.test(id)) return "apple";
  if (/^0x|ARM/i.test(id)) return "arm";
  return "unknown";
}

export function parseOsRelease(text: string): string | undefined {
  const v = text.match(/^PRETTY_NAME="?([^"\n]*)"?/m)?.[1];
  return v || undefined;
}

/** `wsl.exe -l -q` writes UTF-16LE; read as latin1, every character is followed by NUL. */
export function parseWslList(raw: string): string[] {
  return (
    raw
      // biome-ignore lint/suspicious/noControlCharactersInRegex: wsl.exe prints UTF-16LE; dropping NULs decodes it.
      .replace(/\u0000/g, "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

/** `lspci` (all lines); returns only display controllers. */
export function parseLspciGpus(out: string): Gpu[] {
  return lines(out)
    .filter((l) => /(VGA compatible controller|3D controller|Display controller):/.test(l))
    .map((l) => {
      const model = l.replace(/^.*?(?:controller):\s*/, "").replace(/\s*\(rev [0-9a-f]+\)$/, "");
      return { vendor: gpuVendorFrom(model), model };
    });
}

export function gpuVendorFrom(text: string): GpuVendor {
  if (/NVIDIA/i.test(text)) return "nvidia";
  if (/\bAMD\b|\bATI\b|Advanced Micro Devices|Radeon/.test(text)) return "amd";
  if (/Intel/i.test(text)) return "intel";
  if (/Apple/i.test(text)) return "apple";
  return "unknown";
}

/** `rocminfo`: distinct gfx architectures, in order of appearance. */
export function parseRocminfoArchs(out: string): string[] {
  const found = [...out.matchAll(/^\s*Name:\s*(gfx[0-9a-f]+)\s*$/gm)].map((m) => m[1] as string);
  return [...new Set(found)];
}

/** `system_profiler -json SPDisplaysDataType` (macOS). */
export function parseSystemProfilerDisplays(json: string): Gpu[] {
  try {
    const data = JSON.parse(json) as { SPDisplaysDataType?: Array<Record<string, string>> };
    return (data.SPDisplaysDataType ?? []).map((d) => {
      const model = d.sppci_model ?? d._name ?? "unknown";
      return { vendor: gpuVendorFrom(`${d.spdisplays_vendor ?? ""} ${model}`), model };
    });
  } catch {
    return [];
  }
}

/** `pmset -g batt` (macOS). */
export function parsePmset(out: string): { onBattery: boolean; percent?: number } {
  const onBattery = /Battery Power/.test(out);
  const pct = out.match(/(\d+)%/)?.[1];
  return pct ? { onBattery, percent: Number(pct) } : { onBattery };
}

/** Output of `gmx --version`. */
export function parseGmxVersion(out: string): string | undefined {
  return out.match(/GROMACS version:\s*(\S+)/)?.[1];
}

function lines(out: string): string[] {
  return out
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

/** /proc/meminfo: MemAvailable in bytes. */
export function parseMeminfoAvailable(text: string): number | undefined {
  const kb = text.match(/^MemAvailable:\s+(\d+)\s+kB/m)?.[1];
  return kb ? Number(kb) * 1024 : undefined;
}

/** `vm_stat` (macOS): free + inactive + speculative pages, which the system can reclaim. */
export function parseVmStatAvailable(out: string): number | undefined {
  const page = Number(out.match(/page size of (\d+) bytes/)?.[1]);
  if (!page) return undefined;
  const pages = (name: string) => Number(out.match(new RegExp(`Pages ${name}:\\s+(\\d+)`))?.[1] ?? 0);
  return (pages("free") + pages("inactive") + pages("speculative")) * page;
}

/** First version number (x.y or x.y.z) in `--version` output. Prefers the "vX.Y.Z" form. */
export function firstVersion(out: string): string | undefined {
  return out.match(/\(v(\d+\.\d+(?:\.\d+)?)\)/)?.[1] ?? out.match(/(\d+\.\d+(?:\.\d+)?)/)?.[1];
}

export function parseHipccVersion(out: string): string | undefined {
  return out.match(/HIP version:\s*(\d+\.\d+(?:\.\d+)?)/)?.[1];
}

export function parseIcpxVersion(out: string): string | undefined {
  return out.match(/Compiler\s+(\d{4}\.\d+(?:\.\d+)?)/)?.[1];
}

/** `sysctl -n machdep.cpu.features` e `machdep.cpu.leaf7_features` (macOS Intel). */
export function parseMacCpuFlags(features: string, leaf7: string): string[] {
  return `${features} ${leaf7}`
    .split(/\s+/)
    .filter(Boolean)
    .map((f) => f.toLowerCase().replace("avx1.0", "avx").replace(".", "_"));
}
