# 0017: Supply-chain hardening and dual CI

- Status: Accepted
- Date: 2026-12-23

## Context

An authentication library is a high-value supply-chain target. Compromise of a transitive
dependency, a CI action tag, a published npm token, or an unverified binary download could
affect every downstream application. Relying on a single CI provider or unpinned tooling also
creates blind spots across database engines, browsers, and Node LTS releases.

## Decision

1. **Strict package-manager & dependency policy (`pnpm-workspace.yaml`):**
   - Enforce `minimumReleaseAge: 4320` (3-day cooldown on new releases, matching Dependabot).
   - Enforce `strictDepBuilds: true` (install scripts off by default; any new script fails install
     until explicitly reviewed) and `blockExoticSubdeps: true` (registry-only dependencies).
   - Keep runtime dependencies minimal (`@authward/core` depends only on `zod`) and ship zero
     install scripts in `@authward/*` packages.
   - Always document and invoke the scoped CLI (`npx @authward/cli`) to eliminate unscoped
     typosquatting risk.
2. **Dual CI (GitHub Actions + CircleCI):**
   - Both `.github/workflows/ci.yml` and `.circleci/config.yml` enforce lint, 250-line check,
     skills/JSR/reference sync, Knip, build, runtime check, size budgets, pack check, typecheck,
     Node 22/24/26 test matrix, coverage floors, real database adapter suites (PostgreSQL, MySQL,
     MSSQL, MongoDB), Playwright E2E, gitleaks, `pnpm audit`, OSV-Scanner, and Semgrep CE.
   - CircleCI additionally runs cross-browser Playwright (Chromium, Firefox, WebKit) and nightly
     Stryker mutation testing. GitHub Actions additionally runs CodeQL (`javascript-typescript`
     and `actions`) and OpenSSF Scorecard.
   - PR workflows run with zero secrets, pinned action commit SHAs / Docker digests, and
     checksum-verified scanner binaries.
3. **Tokenless OIDC release pipeline (`.github/workflows/release.yml`):**
   - Publish only from `main` via manual `workflow_dispatch` with maintainer approval on the
     `npm` environment, using npm OIDC trusted publishing (`--provenance`), topological publish
     ordering, automatic pre-release `--tag` derivation, and CycloneDX SBOM artifact generation.

## Consequences

Higher upfront maintenance when bumping pinned SHAs or overriding urgent CVEs (handled via
`minimumReleaseAgeExclude` / `overrides` as documented in `docs/security/supply-chain.md`), in
exchange for reproducible, auditable builds and strong protection against supply-chain attacks.
