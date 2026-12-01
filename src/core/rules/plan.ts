import { posix } from "node:path";
import { KNOWN_MD5, micromambaUrl, sourceTarballUrl } from "../releases.js";
import type {
  Choices,
  GpuBackend,
  InstallMethod,
  MachineReport,
  Paths,
  Plan,
  Step,
  VersionRequirements,
} from "../types.js";
import { atLeast } from "../version.js";
import { FEATURE_LABELS, featureAvailability } from "./features.js";
import { chooseGpuBackend, type GpuDecision } from "./gpu.js";
import { buildJobs } from "./jobs.js";
import { recommendMethod, SOURCE_ONLY } from "./method.js";
import { ALLOWED_OVERRIDES } from "./patch.js";

const { join, dirname } = posix;

/**
 * Builds the installation plan. Pure function: same input, same plan.
 * The AI never replaces this function; it only proposes patches that go through `validatePatch`.
 */
export function decide(m: MachineReport, input: Choices, req: VersionRequirements, paths: Paths): Plan {
  const warnings: string[] = [];
  const method: InstallMethod = input.method ?? recommendMethod(m, input.features, req).method;
  // Availability describes a build from source on this machine. The UI only offers available
  // features, but the CLI (--enable) and AI proposals can ask for any of them.
  const features = { ...input.features };
  if (method === "source") {
    for (const a of featureAvailability(m, req)) {
      if (a.available || !features[a.id]) continue;
      features[a.id] = false;
      warnings.push(`${FEATURE_LABELS[a.id].title} is not available: ${a.reason ?? "unknown reason"}`);
    }
  }
  const choices: Choices = { ...input, features };
  const f = features;
  const gpu: GpuDecision = f.gpu === false ? {} : chooseGpuBackend(m, req);
  const backend = gpu.backend;
  const variant = [backend ? backend.toLowerCase() : "cpu", f.mpi && "mpi", f.double && "double"]
    .filter(Boolean)
    .join("-");
  const binary = `gmx${f.mpi ? "_mpi" : ""}${f.double ? "_d" : ""}`;
  if (gpu.warning) warnings.push(gpu.warning);
  if (f.double) warnings.push("Double precision makes simulations much slower.");

  const ignored = SOURCE_ONLY.filter((id) => f[id]);
  if (method !== "source" && ignored.length) {
    warnings.push(
      `Chosen features the ready-made package does not offer will be ignored: ${ignored.join(", ")}. Build from source to get them.`,
    );
  }

  if (method === "brew") return brewPlan(choices.version, variant, warnings);
  if (method === "conda") return condaPlan(m, choices, paths, backend, variant, binary, warnings);
  return sourcePlan(m, choices, req, paths, gpu, variant, binary, warnings);
}

function sourcePlan(
  m: MachineReport,
  choices: Choices,
  req: VersionRequirements,
  paths: Paths,
  gpu: GpuDecision,
  variant: string,
  binary: string,
  warnings: string[],
): Plan {
  const f = choices.features;
  const v = choices.version;
  const backend = gpu.backend;
  const installPrefix = join(paths.installRoot, `${v}-${variant}`);
  const tarball = join(paths.workRoot, "downloads", `gromacs-${v}.tar.gz`);
  const srcRoot = join(paths.workRoot, "src");
  const sourceDir = join(srcRoot, `gromacs-${v}`);
  const buildDir = join(paths.workRoot, "build", `${v}-${variant}`);
  const jobs = choices.jobs ?? buildJobs(m, backend);

  const opts: Record<string, string> = {
    CMAKE_INSTALL_PREFIX: installPrefix,
    CMAKE_BUILD_TYPE: "Release",
    GMX_BUILD_OWN_FFTW: "ON",
    GMX_GPU: backend ?? "OFF",
  };
  // Every option the app controls is sent explicitly, ON or OFF. Leaving one out would let a
  // value from an earlier attempt survive in the build folder's CMake cache.
  const onOff = (v: boolean | undefined) => (v ? "ON" : "OFF");
  opts.REGRESSIONTEST_DOWNLOAD = onOff(f.regressionTests);
  Object.assign(opts, gpuOptions(m, gpu));
  opts.GMX_MPI = onOff(f.mpi);
  opts.GMX_DOUBLE = onOff(f.double);
  opts.GMX_USE_PLUMED = onOff(f.plumed);
  opts.GMX_USE_COLVARS = f.colvars === false ? "none" : "internal";
  opts.GMX_USE_HDF5 = onOff(f.h5md);
  opts.GMX_HWLOC = onOff(f.hwloc);
  opts.GMX_PYTHON_PACKAGE = onOff(f.gmxapi);

  const simd = simdOverride(m);
  if (simd) {
    opts.GMX_SIMD = simd.value;
    warnings.push(simd.why);
  }
  for (const [k, val] of Object.entries(choices.overrides ?? {})) {
    if (ALLOWED_OVERRIDES[k]?.test(val)) opts[k] = val;
  }
  if (!f.regressionTests) warnings.push("Without regression tests there is no way to confirm the build is correct.");

  const env = toolchainEnv(m, req, f.mpi === true, backend);
  const envDir = join(paths.workRoot, "env");
  const mamba = join(paths.workRoot, "bin", "micromamba");
  const mambaEnv = { MAMBA_ROOT_PREFIX: join(paths.workRoot, "mamba") };
  const tool = (args: string[]): Pick<Step, "command" | "args" | "env"> =>
    env.needed
      ? { command: mamba, args: ["run", "-p", envDir, "cmake", ...args], env: mambaEnv }
      : { command: "cmake", args };

  const steps: Step[] = [];
  if (env.needed) {
    steps.push(bootstrapStep(m, paths));
    steps.push({
      id: "toolchain",
      label: "Set up the compiler and build tools (private environment)",
      command: mamba,
      args: ["create", "-y", "-p", envDir, "-c", "conda-forge", "--override-channels", ...env.packages],
      env: mambaEnv,
      resumable: true,
    });
  }
  steps.push(
    {
      id: "download",
      label: `Download GROMACS ${v}`,
      url: sourceTarballUrl(v),
      file: tarball,
      resumable: true,
    },
    {
      id: "verify",
      label: "Verify file integrity (md5)",
      file: tarball,
      ...(KNOWN_MD5[v] ? { md5: KNOWN_MD5[v] } : {}),
      resumable: true,
    },
    {
      id: "extract",
      label: "Extract the source code",
      command: "tar",
      args: ["-xzf", tarball, "-C", srcRoot],
      resumable: true,
    },
    {
      id: "configure",
      label: "Configure (CMake)",
      // --fresh (CMake 3.24+) starts from an empty cache, so options dropped since the last
      // attempt (for example an advanced GMX_SIMD override) do not stick.
      ...tool(["--fresh", "-S", sourceDir, "-B", buildDir, ...Object.entries(opts).map(([k, val]) => `-D${k}=${val}`)]),
      resumable: true,
    },
    {
      id: "build",
      label: `Build (${jobs} parallel ${jobs === 1 ? "job" : "jobs"})`,
      ...tool(["--build", buildDir, "-j", String(jobs)]),
      heavy: true,
      resumable: true,
    },
  );
  if (f.regressionTests) {
    steps.push({
      id: "test",
      label: "Run the tests (make check)",
      ...tool(["--build", buildDir, "--target", "check", "-j", String(jobs)]),
      heavy: true,
      resumable: true,
    });
  }
  steps.push(
    { id: "install", label: "Install", ...tool(["--install", buildDir]), resumable: true },
    smokeStep(join(installPrefix, "bin", binary)),
  );

  return {
    method: "source",
    version: v,
    variant,
    installPrefix,
    buildDir,
    sourceDir,
    ...(backend ? { gpuBackend: backend } : {}),
    cmakeOptions: opts,
    jobs,
    warnings,
    steps,
    ...(env.needed ? { envDir } : {}),
    binary,
    activation: `source ${join(installPrefix, "bin", "GMXRC")}`,
  };
}

function condaPlan(
  m: MachineReport,
  choices: Choices,
  paths: Paths,
  backend: GpuBackend | undefined,
  variant: string,
  binary: string,
  warnings: string[],
): Plan {
  const f = choices.features;
  const installPrefix = join(paths.installRoot, `conda-${variant}`);
  const mamba = join(paths.workRoot, "bin", "micromamba");
  const cuda = backend === "CUDA" || (f.gpu !== false && m.gpus.some((g) => g.vendor === "nvidia"));
  const build = `${f.mpi ? "mpi_openmpi" : "nompi"}${cuda ? "_cuda" : ""}${f.double ? "_dblprec" : ""}*`;
  warnings.push(`conda-forge installs the newest version it publishes, which may be older than ${choices.version}.`);
  if (cuda && !(m.os.platform === "linux" && m.os.arch === "x64")) {
    warnings.push("conda-forge only publishes CUDA builds for Linux x86-64.");
  }
  return {
    method: "conda",
    version: choices.version,
    variant,
    installPrefix,
    buildDir: "",
    sourceDir: "",
    cmakeOptions: {},
    jobs: 1,
    warnings,
    steps: [
      bootstrapStep(m, paths),
      {
        id: "install",
        label: "Install GROMACS from conda-forge",
        command: mamba,
        args: ["create", "-y", "-p", installPrefix, "-c", "conda-forge", "--override-channels", `gromacs=*=${build}`],
        env: { MAMBA_ROOT_PREFIX: join(paths.workRoot, "mamba") },
        resumable: true,
      },
      smokeStep(join(installPrefix, "bin", binary)),
    ],
    binary,
    activation: `export PATH="${join(installPrefix, "bin")}:$PATH"`,
  };
}

function brewPlan(version: string, variant: string, warnings: string[]): Plan {
  warnings.push("Homebrew installs the version it currently publishes, without GPU or MPI.");
  return {
    method: "brew",
    version,
    variant: "cpu",
    installPrefix: "homebrew",
    buildDir: "",
    sourceDir: "",
    cmakeOptions: {},
    jobs: 1,
    warnings:
      variant === "cpu" ? warnings : [...warnings, "Chosen features that Homebrew does not offer were ignored."],
    steps: [
      {
        id: "install",
        label: "Install GROMACS with Homebrew",
        command: "brew",
        args: ["install", "gromacs"],
        resumable: true,
      },
      smokeStep("gmx"),
    ],
    binary: "gmx",
    activation: "Homebrew already puts gmx on your PATH. Open a new terminal and run: gmx --version",
  };
}

function gpuOptions(m: MachineReport, gpu: GpuDecision): Record<string, string> {
  const g = gpu.gpu;
  switch (gpu.backend) {
    case "CUDA":
      return g?.computeCapability ? { CMAKE_CUDA_ARCHITECTURES: g.computeCapability.replace(".", "") } : {};
    case "HIP": {
      const out: Record<string, string> = {};
      const hipcc = m.toolchain.hipcc?.path;
      if (hipcc) {
        const rocm = dirname(dirname(hipcc));
        out.CMAKE_PREFIX_PATH = rocm;
        out.CMAKE_HIP_COMPILER = join(rocm, "bin", "amdclang++");
      }
      if (g?.amdArch) out.GMX_HIP_TARGET_ARCH = g.amdArch;
      return out;
    }
    case "SYCL":
      return { CMAKE_C_COMPILER: "icx", CMAKE_CXX_COMPILER: "icpx" };
    default:
      return {};
  }
}

/** Cases where the install guide recommends a SIMD level other than the auto-detected one. */
function simdOverride(m: MachineReport): { value: string; why: string } | undefined {
  const avx512 = m.cpu.flags.includes("avx512f");
  if (m.cpu.vendor === "intel" && avx512 && /Xeon.*\b(Silver|Bronze)\b/i.test(m.cpu.model)) {
    return {
      value: "AVX2_256",
      why: "This Xeon has a single AVX-512 FMA unit; for this case the GROMACS guide recommends AVX2_256, which is faster.",
    };
  }
  return undefined;
}

interface EnvNeed {
  needed: boolean;
  packages: string[];
}

/** Decides whether the private conda-forge environment is needed and what goes in it. */
function toolchainEnv(
  m: MachineReport,
  req: VersionRequirements,
  mpi: boolean,
  backend: GpuBackend | undefined,
): EnvNeed {
  const t = m.toolchain;
  const macos = m.os.platform === "macos";
  const compilerOk = macos
    ? t.openmp === true && atLeast(t.clang?.version, req.clang)
    : atLeast(t.gcc?.version, req.gcc) || (atLeast(t.clang?.version, req.clang) && t.openmp !== false);
  const cmakeOk = atLeast(t.cmake?.version, req.cmake);
  const toolsOk = Boolean(t.make && t.tar && t.perl);
  const mpiOk = !mpi || Boolean(t.mpicc);
  if (compilerOk && cmakeOk && toolsOk && mpiOk) return { needed: false, packages: [] };

  const packages = ["cmake", "make", "perl"];
  // With CUDA, nvcc needs a compatible host compiler: keep the system one if it is good enough.
  const keepSystemCompiler = compilerOk && backend === "CUDA";
  if (!keepSystemCompiler) packages.push("c-compiler", "cxx-compiler");
  if (macos) packages.push("llvm-openmp");
  if (mpi && !t.mpicc) packages.push("openmpi");
  return { needed: true, packages };
}

function bootstrapStep(m: MachineReport, paths: Paths): Step {
  return {
    id: "bootstrap",
    label: "Download micromamba (the installer's package manager)",
    url: micromambaUrl(m.os.platform, m.os.arch),
    file: join(paths.workRoot, "bin", "micromamba"),
    resumable: true,
  };
}

function smokeStep(gmx: string): Step {
  return {
    id: "smoke",
    label: "Check the installation (gmx --version)",
    command: gmx,
    args: ["--version"],
    resumable: true,
  };
}
