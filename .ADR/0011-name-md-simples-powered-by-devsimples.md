# 0011. The product is called MD Simples, powered by DevSimples

- Status: Superseded by 0015
- Date: 2026-11-30
- Related: ADR 0002, ADR 0012

## Context

An earlier working name collided with another product. The project needed its own name, and DevSimples (https://devsimples.com.br/), which builds and maintains it, should be credited in the app.

## Decision

- The product name is **MD Simples** ("MD" for molecular dynamics; "Simples" matches DevSimples).
- "Powered by DevSimples" appears at the bottom of the sidebar on every screen, linking to https://devsimples.com.br/ (allowed in the external-link allowlist), in the CLI help, in the README and in the package metadata.
- Identifiers: app ID `br.com.devsimples.mdsimples`, package `md-simples`, CLI `md-simples`, working folder `~/.mdsimples`, shell-profile marker `# Added by MD Simples (GROMACS)`.
- The word "GROMACS" is used only descriptively ("installer for GROMACS", the repository name `gromacs-wizard`), never as part of the product name, to avoid suggesting an official GROMACS project.

## Alternatives considered

- Keeping the earlier working name: rejected because of the collision.

## Consequences

- A web search on 2026-11-30 found no product with this name. That is not a trademark search.
- The otter mascot may be redrawn later.
