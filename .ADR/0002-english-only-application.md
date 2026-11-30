# 0002. The application, CLI and README are in English

- Status: Accepted
- Date: 2026-11-30
- Related: ADR 0011

## Context

The first version was written in Portuguese. The product targets students and researchers worldwide and will be published as open source on GitHub. The author decided that the whole application and its tutorial must be in English.

## Decision

- English for every user-facing text: UI, check results, warnings, plan step labels, error messages, CLI help and output.
- English for the instructions sent to Claude, and Claude is told to answer in English.
- English for code, comments, test names and test data.
- English for the README (the user tutorial) and for the ADRs.
- Internal planning notes are kept outside this repository.

## Alternatives considered

- **Portuguese UI with English code**, as in the first version. Rejected by the author.
- **Internationalization (i18n) from day one.** Adds a translation layer and string catalogs before there is any user who needs a second language. Can be added later; strings are already concentrated in `src/core/rules`, `src/renderer/src` and `src/cli`.

## Consequences

- Portuguese-speaking users see an English UI until i18n is added.
- Tests assert English messages, so translating again later means updating those assertions.
