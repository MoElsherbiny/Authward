# Releasing Authward

This page is for maintainers. It covers the ongoing release workflow, pre-releases, incident
recovery, and the one-time npm trusted publishing setup.

All 44 packages in `packages/` are published together with one shared lockstep version (the `fixed`
group in `.changeset/config.json`). The packages in `tooling/` are never published.

- [First public release](#first-public-release)
- [Each release](#each-release)
- [Pre-releases](#pre-releases)
- [If a release goes wrong](#if-a-release-goes-wrong)
- [Repository and npm setup](#repository-and-npm-setup)

### Why there are 44 packages

We looked at folding the small framework packages into subpaths of one package, and kept them
apart:

- **Peers differ.** `@authward/fastify` needs Fastify and `@authward/nestjs` needs NestJS. In one
  package every peer would have to be optional, so your package manager could no longer tell you
  that yours is missing or too old.
- **Runtimes differ.** The packages for web-standard frameworks run anywhere, and
  `pnpm check:runtime` proves it per package. The ones for Node.js servers import `node:*`.
- **You install and read less.** An app downloads and audits only the packages it uses.

The cost of the split is in releasing, so that part is automated: one shared version, one
workflow, topological publish order, and a verification step that confirms every version resolves
on npm.

## First public release

Until the reviewed launch pull request, all 44 `packages/*/package.json` keep `"private": true` and
`.changeset/config.json` keeps `"access": "restricted"`. The first release takes four steps:

1. Open a reviewed release PR that removes `"private": true` from all 44 `packages/*/package.json`
   files and changes `"access": "restricted"` to `"access": "public"` in `.changeset/config.json`.
2. On that branch, run `pnpm version-packages` to consume `.changeset/first-release.md` into
   `1.0.0` (and sync `jsr.json`), verify `pnpm check` passes, and merge to `main`.
3. Complete the one-time [npm trusted publishing bootstrap](#bootstrapping-npm-trusted-publishing-for-new-packages)
   so all 44 `@authward/*` packages exist on npm and trust `.github/workflows/release.yml` via OIDC.
4. Run **Actions → Release → Run workflow** on `main` with **dry run** on. The `check` job now
   verifies that every package has `"private"` unset and `.changeset/config.json` has
   `"access": "public"` before any maintainer approval is requested. Inspect the uploaded tarballs
   and `sbom.cdx.json`, then run again with **dry run** off.

## Each release

1. Confirm every user-facing change to a publishable package has a changeset (`pnpm changeset`) and
   that `README.md`, `packages/*/README.md`, `docs/`, and `CHANGELOG.md` reflect the changes. Run
   `pnpm reference:sync` and `pnpm skills:sync` whenever public APIs, options, package READMEs, or
   `docs/api/*.md` changed.
2. On a branch, run `pnpm version-packages`. It consumes pending changesets into lockstep version
   bumps and per-package `CHANGELOG.md` entries, and runs `pnpm jsr:sync` to update `jsr.json` and formats the result.
   Open a pull request named `Release vX.Y.Z`, review the generated changelogs, and merge once
   `pnpm check` passes.
3. In GitHub, open **Actions → Release → Run workflow** on `main` with **dry run** on.
   Nothing is published. Two jobs run:
   - `check` runs `pnpm check` and `pnpm audit --audit-level high`, fails if a changeset is still
     unreleased, and uploads the packed archives.
   - `sbom` uploads a CycloneDX list of the production dependencies, `sbom.cdx.json`.
4. Run it again with **dry run** off. The `publish` job waits for maintainer approval on the `npm`
   environment, then publishes packages in topological dependency order (so dependencies land
   before dependents) with [provenance](https://docs.npmjs.com/generating-provenance-statements)
   and the appropriate npm dist-tag (`latest` for stable releases, or the pre-release identifier
   such as `alpha`, `beta`, or `rc`). Its last check polls npm for every published version for up
   to 10 minutes and fails with a list of any that do not resolve. If that happens, re-run the
   workflow: versions already on npm are skipped.
5. Tag the commit the release was built from with a signed tag, then push it. The workflow
   summary prints the exact command:

   ```sh
   git checkout main && git pull
   git tag -s vX.Y.Z <commit> -m "Authward vX.Y.Z"
   git push origin vX.Y.Z
   ```

   Set up signing once with `git config --global user.signingkey <key>` and
   `git config --global tag.gpgSign true` (GPG or SSH keys both work).
6. Create a GitHub release from the tag, paste the `@authward/core` changelog summary (calling out
   any breaking changes or schema migrations), and attach `sbom.cdx.json` from the
   `sbom-<run id>` workflow artifact.

## Pre-releases

Use pre-release mode for alpha, beta, and release-candidate builds:

```sh
pnpm changeset pre enter alpha   # or beta, rc
pnpm version-packages             # e.g. 1.1.0-alpha.0
# then publish through Actions -> Release. It uses the alpha tag, so latest doesn't move
pnpm changeset pre exit           # back to normal releases
```

Users install a pre-release with `npm install @authward/core@alpha` (or test the CLI with
`npx @authward/cli@alpha init`).

## If a release goes wrong

- **Broken build on npm:** publish a fixed patch version. Use `npm deprecate` on the bad
  version with a one-line reason. Do not unpublish unless it leaked a secret.
- **Leaked secret in a tarball:** revoke the secret first, then unpublish within 72 hours
  and publish a clean version. `pnpm check:pack` refuses `.env`, `.pem` and `.npmrc` files, and
  gitleaks scans every commit, but neither can recognize every secret.
- **Security fix:** follow [SECURITY.md](./SECURITY.md) and
  [docs/security/runbooks.md](./docs/security/runbooks.md), release the fix first, then
  publish the advisory.

## Repository and npm setup

Maintainer reference for branch protection, npm OIDC trusted publishing, and adding a new package
to the `@authward` scope.

### Protect the repository

- **`main`:** pull requests only, with one approval and a CODEOWNERS review, resolved conversations and
  an up-to-date branch. No force pushes. Require the jobs of `ci.yml` on GitHub Actions and of the `ci`
  workflow on CircleCI.
- **`v*` tags:** only administrators may create or delete them.
- **The `npm` environment:** deployments from `main` only, after a maintainer's approval.
- **Security features:** keep CodeQL (`.github/workflows/codeql.yml`), OpenSSF Scorecard
  (`.github/workflows/scorecard.yml`), private vulnerability reporting, and GitHub Discussions enabled.
- **CircleCI project settings:** build forked pull requests, but never pass secrets to them. Keep the
  `nightly` trigger at 02:00 UTC on `main` for security scans and mutation tests.

### Bootstrapping npm trusted publishing for new packages

npm configures OIDC trusted publishing only for packages that already exist on the registry. When
adding a brand-new `@authward/*` package (or bootstrapping a new scope):

1. Turn on two-factor authentication for your npm account, use npm 11.15 or later, and sign in with
   `npm login` from a clean checkout. `npm trust` does not accept tokens that bypass two-factor.
2. Preview with `node tooling/release/bootstrap.mjs`, then run with `--publish` to create the
   `0.0.0-bootstrap.0` placeholder on the `bootstrap` tag (existing packages on npm are skipped
   automatically, so re-running safely bootstraps only newly added packages). When npm asks for
   two-factor, choose to skip it for the next 5 minutes. The unscoped `authward` name is
   reserved statically against typosquatting and is not published by `release.yml`.
3. Run `node tooling/release/bootstrap.mjs --trust`. It lets `release.yml` publish every
   `@authward/*` package. Then run `npm logout`, and disable token-based publishing on npmjs.com so
   releases authenticate solely via GitHub OIDC.
4. After the first real release, preview `node tooling/release/retire.mjs`, then run it with `--run`.
   It deprecates the empty versions, `0.0.0-bootstrap.0` and npm's own `0.0.0-stage`, and removes the
   `bootstrap` tag. npm asks you to approve each command in the browser, two for a new package. It
   stops at the first error, and running it again goes on from there.
5. **JSR status:** npm is the live registry (including on Deno via `npm:@authward/*` specifiers).
   The `packages/*/jsr.json` manifests (kept in sync by `pnpm jsr:sync`) are prepared ahead of a
   future JSR release; JSR publishing requires adding explicit source extensions / import maps and
   a dedicated maintainer-approved CI workflow — never publish to JSR manually from a workstation.
