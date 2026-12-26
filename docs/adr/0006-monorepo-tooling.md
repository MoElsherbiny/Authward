# 0006: pnpm, Turborepo, Biome, Vitest and tsdown

- Status: Accepted
- Date: 2026-12-20

## Context

Many small packages must build, lint and test the same way, fast, with free tools.

## Decision

- **pnpm workspaces** for strict, fast installs, and **Turborepo** for task caching.
- **Biome** for linting and formatting in one fast tool.
- **Vitest** for tests and coverage, **tsdown** for ESM builds with declarations.
- **TypeScript** in strict mode with `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes` and `isolatedDeclarations`.
- **Changesets** for versioning. All packages share one version.
- **CI** runs on Node.js 22, 24 and 26, the supported release lines in December 2026.
  Node.js 20 reached end of life in April 2026 and current Vitest, tsdown and Changesets no
  longer support it.

## Consequences

One command (`pnpm check`) runs every gate locally and in CI. Contributors need
Node.js 22.18 or newer.
