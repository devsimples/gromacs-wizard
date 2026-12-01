import { describe, expect, it } from "vitest";
import {
  firstVersion,
  parseCmakeVersion,
  parseCompilerVersion,
  parseCpuinfo,
  parseGmxVersion,
  parseHipccVersion,
  parseIcpxVersion,
  parseLspciGpus,
  parseMacCpuFlags,
  parseMeminfoAvailable,
  parseNvccVersion,
  parseNvidiaSmi,
  parseOsRelease,
  parsePmset,
  parseRocminfoArchs,
  parseSystemProfilerDisplays,
  parseVmStatAvailable,
  parseWslList,
} from "./parsers.js";

describe("parseNvidiaSmi", () => {
  it("reads name, VRAM in MiB, driver and compute capability of each GPU", () => {
    const out = "NVIDIA GeForce RTX 3080, 10240, 550.54.14, 8.6\nTesla V100-SXM2-16GB, 16384, 535.104.05, 7.0\n";
    expect(parseNvidiaSmi(out)).toEqual([
      {
        vendor: "nvidia",
        model: "NVIDIA GeForce RTX 3080",
        vramBytes: 10240 * 1024 ** 2,
        driver: "550.54.14",
        computeCapability: "8.6",
      },
      {
        vendor: "nvidia",
        model: "Tesla V100-SXM2-16GB",
        vramBytes: 16384 * 1024 ** 2,
        driver: "535.104.05",
        computeCapability: "7.0",
      },
    ]);
  });
});

describe("parseCompilerVersion", () => {
  it("recognizes GCC", () => {
    expect(parseCompilerVersion("gcc (Ubuntu 13.2.0-23ubuntu4) 13.2.0\nCopyright (C) 2023")).toEqual({
      kind: "gcc",
      version: "13.2.0",
    });
  });
  it("recognizes Apple's Clang even when invoked as gcc", () => {
    expect(
      parseCompilerVersion("Apple clang version 17.0.0 (clang-1700.0.13.5)\nTarget: arm64-apple-darwin25.5.0"),
    ).toEqual({ kind: "apple-clang", version: "17.0.0" });
  });
  it("recognizes LLVM Clang", () => {
    expect(parseCompilerVersion("Ubuntu clang version 18.1.3 (1ubuntu1)\nTarget: x86_64-pc-linux-gnu")).toEqual({
      kind: "clang",
      version: "18.1.3",
    });
  });
});

describe("parseCmakeVersion", () => {
  it("extracts the version", () => {
    expect(parseCmakeVersion("cmake version 3.28.3\n\nCMake suite maintained and supported by Kitware")).toBe("3.28.3");
  });
});

describe("parseNvccVersion", () => {
  it("extracts the CUDA release", () => {
    expect(
      parseNvccVersion("nvcc: NVIDIA (R) Cuda compiler driver\nCuda compilation tools, release 12.4, V12.4.131"),
    ).toBe("12.4");
  });
});

describe("parseCpuinfo", () => {
  it("reads model, vendor, flags and distinct physical cores", () => {
    const block = (proc: number, core: number) =>
      `processor\t: ${proc}\nvendor_id\t: AuthenticAMD\nmodel name\t: AMD Ryzen 9 5950X 16-Core Processor\nphysical id\t: 0\ncore id\t\t: ${core}\nflags\t\t: fpu sse2 sse4_1 avx avx2 fma\n`;
    const text = [block(0, 0), block(1, 0), block(2, 1), block(3, 1)].join("\n");
    expect(parseCpuinfo(text)).toEqual({
      model: "AMD Ryzen 9 5950X 16-Core Processor",
      vendor: "amd",
      flags: ["fpu", "sse2", "sse4_1", "avx", "avx2", "fma"],
      physicalCores: 2,
      logicalCores: 4,
    });
  });
});

describe("parseOsRelease", () => {
  it("uses PRETTY_NAME", () => {
    expect(parseOsRelease('NAME="Ubuntu"\nVERSION_ID="24.04"\nPRETTY_NAME="Ubuntu 24.04.1 LTS"\nID=ubuntu\n')).toBe(
      "Ubuntu 24.04.1 LTS",
    );
  });
});

describe("parseWslList", () => {
  it("reads the UTF-16 output of wsl -l -q, ignoring NULs and blank lines", () => {
    const utf16 = Buffer.from("Ubuntu-24.04\r\ndocker-desktop\r\n\r\n", "utf16le").toString("latin1");
    expect(parseWslList(utf16)).toEqual(["Ubuntu-24.04", "docker-desktop"]);
  });
});

describe("parseLspciGpus", () => {
  it("reads VGA and 3D controllers and identifies the vendor", () => {
    const out = [
      "00:02.0 VGA compatible controller: Intel Corporation Alder Lake-P GT2 [Iris Xe Graphics] (rev 0c)",
      "01:00.0 3D controller: NVIDIA Corporation GA107M [GeForce RTX 3050 Mobile] (rev a1)",
      "03:00.0 VGA compatible controller: Advanced Micro Devices, Inc. [AMD/ATI] Navi 21 [Radeon RX 6800/6800 XT / 6900 XT] (rev c1)",
      "00:1f.3 Audio device: Intel Corporation Alder Lake PCH-P High Definition Audio Controller (rev 01)",
    ].join("\n");
    expect(parseLspciGpus(out).map((g) => g.vendor)).toEqual(["intel", "nvidia", "amd"]);
  });
});

describe("parseRocminfoArchs", () => {
  it("lists the distinct gfx architectures", () => {
    const out =
      "  Name:                    gfx90a\n  Marketing Name:          AMD Instinct MI210\n  Name:                    gfx90a\n  Name:                    gfx1030\n";
    expect(parseRocminfoArchs(out)).toEqual(["gfx90a", "gfx1030"]);
  });
});

describe("parseSystemProfilerDisplays", () => {
  it("reads the Apple GPU from system_profiler JSON", () => {
    const json = JSON.stringify({
      SPDisplaysDataType: [{ sppci_model: "Apple M2 Pro", sppci_cores: "19", spdisplays_vendor: "sppci_vendor_Apple" }],
    });
    expect(parseSystemProfilerDisplays(json)).toEqual([{ vendor: "apple", model: "Apple M2 Pro" }]);
  });
});

describe("parsePmset", () => {
  it("detects battery power and percentage", () => {
    expect(
      parsePmset(
        "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=123)\t85%; discharging; 4:10 remaining present: true",
      ),
    ).toEqual({ onBattery: true, percent: 85 });
  });
  it("detects AC power", () => {
    expect(
      parsePmset(
        "Now drawing from 'AC Power'\n -InternalBattery-0 (id=123)\t100%; charged; 0:00 remaining present: true",
      ),
    ).toEqual({ onBattery: false, percent: 100 });
  });
});

describe("parseGmxVersion", () => {
  it("reads the version from the gmx --version header", () => {
    expect(
      parseGmxVersion(
        "                  :-) GROMACS - gmx, 2026.4 (-:\n\nExecutable:   /usr/local/gromacs/bin/gmx\nGROMACS version:    2026.4\n",
      ),
    ).toBe("2026.4");
  });
});

describe("parseMeminfoAvailable", () => {
  it("uses MemAvailable (includes cache the system can free), in bytes", () => {
    expect(
      parseMeminfoAvailable("MemTotal:       65536000 kB\nMemFree:         1024000 kB\nMemAvailable:   40960000 kB\n"),
    ).toBe(40960000 * 1024);
  });
});

describe("parseVmStatAvailable", () => {
  it("adds free, inactive and speculative pages times the reported page size", () => {
    const out =
      "Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free:                                    18068.\nPages active:                                 376899.\nPages inactive:                               365583.\nPages speculative:                              9979.\n";
    expect(parseVmStatAvailable(out)).toBe((18068 + 365583 + 9979) * 16384);
  });
});

describe("firstVersion", () => {
  it("takes the first version number from common --version outputs", () => {
    expect([
      firstVersion("GNU Make 4.3\nBuilt for x86_64-pc-linux-gnu"),
      firstVersion("git version 2.43.0"),
      firstVersion("\nThis is perl 5, version 38, subversion 2 (v5.38.2) built for"),
      firstVersion("Python 3.12.3"),
    ]).toEqual(["4.3", "2.43.0", "5.38.2", "3.12.3"]);
  });
});

describe("parseHipccVersion", () => {
  it("reads the HIP version", () => {
    expect(parseHipccVersion("HIP version: 6.2.41133-dd7f95766\nAMD clang version 18.0.0git")).toBe("6.2.41133");
  });
});

describe("parseIcpxVersion", () => {
  it("reads the oneAPI DPC++ version", () => {
    expect(parseIcpxVersion("Intel(R) oneAPI DPC++/C++ Compiler 2025.0.4 (2025.0.4.20241205)")).toBe("2025.0.4");
  });
});

describe("parseMacCpuFlags", () => {
  it("normalizes Intel macOS sysctl features to the Linux format", () => {
    expect(parseMacCpuFlags("FPU SSE SSE2 SSE4.1 AVX1.0", "AVX2 BMI1 AVX512F")).toEqual([
      "fpu",
      "sse",
      "sse2",
      "sse4_1",
      "avx",
      "avx2",
      "bmi1",
      "avx512f",
    ]);
  });
});
