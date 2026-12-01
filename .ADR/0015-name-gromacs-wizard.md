# 0015. The product is called gromacs-wizard, with no "Powered by" credit

- Status: Accepted
- Date: 2026-11-30
- Related: ADR 0011 (superseded), ADR 0012

## Context

ADR 0011 named the product MD Simples and added a "Powered by DevSimples" credit across the app, CLI, README and package metadata. The name did not say what the tool does, and the credit pulled attention away from the tool itself. The repository was already called `gromacs-wizard`, which is what people type when they look for help installing GROMACS.

## Decision

- The product is called **gromacs-wizard**. The display name, where a capitalized title fits better (window title, sidebar, macOS app name), is **GROMACS Wizard**.
- There is no "Powered by" credit anywhere. DevSimples remains the copyright holder in `NOTICE` and the author in the package metadata, and the repository stays under the `devsimples` GitHub organization. `devsimples.com.br` is removed from the external-link allowlist because the app no longer links to it.
- Identifiers: package and CLI `gromacs-wizard`, app ID `br.com.devsimples.gromacswizard`, working folder `~/.gromacs-wizard`, shell-profile marker `# Added by GROMACS Wizard`, AI consent key `gromacs-wizard-ai-consent`, folder overrides `GW_INSTALL_ROOT` and `GW_WORK_ROOT`.
- ADR 0011 kept "GROMACS" out of the name to avoid suggesting an official project. That risk is handled instead by using the name descriptively, the same way as the repository name, and by the statement in `NOTICE` that the project is not affiliated with or endorsed by the GROMACS project.

## Alternatives considered

- Keeping MD Simples: rejected; the name was not descriptive.
- Short names such as `gmxup` or `gmx-setup`: rejected; they are harder to find than a name that contains "GROMACS".

## Consequences

- Users of the alpha keep their old working folder `~/.mdsimples`; it is not migrated. It holds only downloads, builds and logs and can be deleted. Installed GROMACS builds in `~/gromacs` are not affected.
- Shell profiles edited by an older build keep the old marker comment. The activation line is matched by content, so it is not added twice.
- The app's Electron user-data folder follows the new product name, so the AI consent is asked again once.
- If the GROMACS project objects to the name, this ADR is superseded and the identifiers above change again.
