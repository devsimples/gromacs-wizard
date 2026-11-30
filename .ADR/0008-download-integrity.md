# 0008. Download integrity: official HTTPS sources plus the published md5

- Status: Accepted
- Date: 2026-11-30
- Related: ADR 0006

## Context

The installer downloads and builds code that will run on the user's machine. GROMACS publishes only an md5 sum per release, on its download page; there is no sha256 or signature.

## Decision

- Sources come only from official hosts over HTTPS: `ftp.gromacs.org`, `micro.mamba.pm`, conda-forge, Homebrew.
- The source tarball is checked against the published md5. Known values are in `KNOWN_MD5` (2026.4: `fbe7d5071dee17e3f448502b1fd30d55`). For other versions the installer reads the md5 from the version's download page on manual.gromacs.org.
- On mismatch, the file is deleted and the step fails with a clear message.
- If no md5 can be found, the installer continues with a visible warning that integrity was not verified.
- The UI repeats the GROMACS security note: input files from unknown sources should be treated like executables.

## Alternatives considered

- **Refuse to install without a checksum.** Would block versions newer than the built-in table when the download page is unreachable.
- **Pin our own sha256 list.** Needs maintenance per release and is no stronger than HTTPS plus the upstream md5 unless upstream signs releases.

## Consequences

- md5 detects corruption but does not resist deliberate tampering; protection against tampering relies on HTTPS.
- Verified end to end: the real 2026.4 download matched the published md5.
