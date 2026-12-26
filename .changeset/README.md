# Changesets

Each pull request that changes a publishable package adds a changeset with `pnpm changeset`.
All 44 `@authward/*` packages share one fixed lockstep version number (configured in
`.changeset/config.json`).

During a release, `pnpm version-packages` consumes pending changesets to bump every package
version in lockstep, update each package's `CHANGELOG.md`, and run `pnpm jsr:sync`. See
[RELEASING.md](../RELEASING.md) for the full release workflow.
