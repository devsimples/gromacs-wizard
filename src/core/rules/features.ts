import type { FeatureAvailability, FeatureId, MachineReport, VersionRequirements } from "../types.js";
import { atLeast } from "../version.js";
import { chooseGpuBackend } from "./gpu.js";

export const FEATURE_LABELS: Record<FeatureId, { title: string; help: string }> = {
  gpu: { title: "GPU acceleration", help: "Uses the graphics card to speed up simulations." },
  mpi: {
    title: "MPI (multiple computers)",
    help: "Only needed to run across several computers at once. On a single machine, the built-in thread-MPI is enough.",
  },
  double: {
    title: "Double precision",
    help: "Slower and usually unnecessary. Useful in specific cases, such as normal-mode analysis.",
  },
  plumed: { title: "PLUMED", help: "Enhanced sampling and collective variables (metadynamics and more)." },
  colvars: { title: "Colvars", help: "Collective variables library, already included in the GROMACS source." },
  h5md: { title: "H5MD trajectories (experimental)", help: "Trajectory format based on HDF5." },
  nnpot: { title: "Neural network potentials", help: "Uses PyTorch models through LibTorch." },
  hwloc: { title: "hwloc", help: "Improves hardware detection at run time." },
  regressionTests: {
    title: "Regression tests",
    help: "Runs the official test suite after building. Recommended: it is the only way to trust the build.",
  },
  gmxapi: { title: "Python API (gmxapi)", help: "Python package to drive GROMACS from scripts." },
};

export function featureAvailability(m: MachineReport, req: VersionRequirements): FeatureAvailability[] {
  const gpu = chooseGpuBackend(m, req);
  const t = m.toolchain;
  const hdf5Ok = atLeast(t.hdf5?.version, req.hdf5);
  return [
    gpu.backend
      ? {
          id: "gpu",
          available: true,
          // OpenCL is deprecated in GROMACS: available, but not on by default.
          defaultOn: gpu.backend !== "OpenCL",
          reason: `${gpu.gpu?.model} via ${gpu.backend}${gpu.warning ? `. ${gpu.warning}` : ""}`,
        }
      : { id: "gpu", available: false, defaultOn: false, reason: gpu.reason ?? "No compatible GPU found." },
    {
      id: "mpi",
      available: true,
      defaultOn: false,
      ...(t.mpicc ? {} : { reason: "The installer sets up OpenMPI in its own environment." }),
    },
    {
      id: "double",
      available: true,
      defaultOn: false,
      reason: "Slower; GROMACS recommends mixed precision in most cases.",
    },
    {
      id: "plumed",
      available: false,
      defaultOn: false,
      reason:
        "Not automated yet: GROMACS only builds the PLUMED interface, and the installer does not set up the PLUMED library it needs to run.",
    },
    { id: "colvars", available: true, defaultOn: true },
    hdf5Ok
      ? { id: "h5md", available: true, defaultOn: false }
      : {
          id: "h5md",
          available: false,
          defaultOn: false,
          reason: `Requires HDF5 ${req.hdf5} or newer${t.hdf5?.version ? ` (found ${t.hdf5.version})` : ""}.`,
        },
    {
      id: "nnpot",
      available: false,
      defaultOn: false,
      reason: "Requires LibTorch with the CXX11 ABI. Not automated in this version of the installer yet.",
    },
    t.hwloc
      ? { id: "hwloc", available: true, defaultOn: true }
      : { id: "hwloc", available: false, defaultOn: false, reason: "hwloc not found." },
    m.network?.gromacsReachable === false
      ? {
          id: "regressionTests",
          available: false,
          defaultOn: false,
          reason: "No network access to download the tests.",
        }
      : { id: "regressionTests", available: true, defaultOn: true },
    {
      id: "gmxapi",
      available: false,
      defaultOn: false,
      reason: "Not automated yet: the installer does not install the gmxapi package into a Python environment.",
    },
  ];
}

export function defaultFeatures(list: FeatureAvailability[]): Partial<Record<FeatureId, boolean>> {
  return Object.fromEntries(list.map((f) => [f.id, f.available && f.defaultOn]));
}
