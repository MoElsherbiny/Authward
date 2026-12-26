# Supply chain

How Authward keeps the code it depends on, and the code it ships, from becoming an attacker's way in.
Read it before you add a dependency, change a workflow or review one of those.

## What goes into a build

- **One lockfile.** `pnpm-lock.yaml` pins every package, direct and indirect, with its integrity
  hash. CI installs with `pnpm install --frozen-lockfile`, so a build never picks up a version
  nobody reviewed.
- **Few runtime dependencies.** `@authward/core` depends on `zod` only. Crypto uses Web Crypto
  and, where the runtime has it, its own `node:crypto` scrypt. Optional packages (`jose` for JWT,
  `@node-saml/node-saml` and `@xmldom/xmldom` for SAML, the database drivers) load only in the
  package that needs them.
- **Overrides for known advisories.** `pnpm-workspace.yaml` forces fixed versions of indirect
  packages that carry an advisory, with the advisory id next to each line.
- **Three-day wait for new releases.** pnpm won't resolve a version published less than three
  days ago (`minimumReleaseAge: 4320`), the same cooldown Dependabot uses.
  - **Emergency CVE override process:** When a high/critical CVE patch is published less than
    3 days ago and cannot wait for the cooldown, add the exact patched package version to
    `minimumReleaseAgeExclude` in `pnpm-workspace.yaml` with a comment naming the CVE/GHSA
    advisory (plus an `overrides` entry if transitive), open a reviewed PR, and remove the
    `minimumReleaseAgeExclude` entry once the 72-hour cooldown window has passed.
- **No install scripts.** Dependency install scripts stay off. `strictDepBuilds` makes the
  install fail when a new package wants one, so a reviewer decides, and the few that were
  reviewed and aren't needed are listed in `ignoredBuiltDependencies`. Dependencies come only
  from the registry, never from git or a URL (`blockExoticSubdeps`).
- **No install scripts of our own.** No package runs code on install. AI agent skills are copied
  by `npx @authward/cli init`, which the user runs and can turn off with `--no-skills`.

## Checks on every pull request

| Check                           | What it catches                                                                    | Job                                             |
| ------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------- |
| `pnpm audit --audit-level high` | Packages with a known high or critical advisory                                    | `security` / `dependency-audit` / `release.yml` |
| OSV-Scanner                     | The same, from the OSV database, which also covers GitHub and ecosystem advisories | `security` / `dependency-audit`                 |
| gitleaks                        | Keys, tokens and passwords committed by mistake, in the whole history              | `security` / `secret-scan`                      |
| Semgrep CE                      | Insecure code patterns: OWASP Top 10, JWT misuse, XSS, hard-coded secrets          | `static-analysis`                               |
| CodeQL                          | Data-flow bugs in TypeScript and GitHub Actions workflows                          | `codeql.yml`                                    |
| OpenSSF Scorecard               | Repository supply-chain posture (pinning, permissions, branch protection)          | `scorecard.yml`                                 |
| Knip                            | Unused files, exports and dependencies, which are attack surface nobody watches    | `lint-and-build` / `lint`                       |

gitleaks and OSV-Scanner are pinned to a version, and each download is checked against a SHA-256 kept in
the workflow file. Semgrep is pinned to a version.

## Keeping dependencies current

Dependabot opens grouped pull requests every Monday for npm packages and GitHub Actions
(`chore(deps): ...`, labeled `dependencies`, capped at 5 open PRs). Security fixes come in
their own group so they are never held back by an unrelated upgrade. A three-day cooldown keeps
a freshly published, possibly hijacked release out until the ecosystem has had time to notice.
Every Dependabot pull request goes through the same checks as any other change, and
`.github/CODEOWNERS` enforces maintainer review on lockfile and workflow changes.

## The CI itself

- Workflows run with `contents: read`. The jobs that need more ask for it themselves: npm publish and
  Scorecard use `id-token: write`, and CodeQL and Scorecard write security events.
- `actions/checkout` runs with `persist-credentials: false`, so later steps can't reuse the token.
- No workflow runs on `pull_request_target`, so code from a fork never runs with secrets.
- Every GitHub Action is pinned to a full commit hash, with its version in a comment, so a moved
  tag can't change what runs. Dependabot proposes new hashes.
- On CircleCI every image is pinned to an exact version, and the Playwright image to its
  digest.

## Releases

Every release goes through `.github/workflows/release.yml`, triggered manually by a maintainer on
`main`:

1. **Check and pack.** One job runs `pnpm check` and `pnpm audit --audit-level high`, and packs every
   package. It records the commit, the package list and the archives in a SHA-512 manifest.
2. **List the dependencies.** A separate job makes the CycloneDX SBOM, `sbom.cdx.json`, for the GitHub
   release. Its tool isn't in the lockfile, so it never runs next to the archives, and the SBOM isn't in
   the manifest.
3. **Approve.** The publish job waits for a maintainer on the `npm` environment.
4. **Publish the same files.** The job checks the manifest, the commit, and the name and version of each
   archive, and refuses a private one. It doesn't build again or run package scripts. It publishes with
   npm's trusted publishing (a short-lived identity token, so no npm token is stored) and provenance.
5. **Check the result.** It waits until npm serves every version. If you run it again, a version that is
   already on npm must match the approved archive.

Maintainers also do these by hand, as [RELEASING.md](../../RELEASING.md) describes: require two-factor
authentication on the npm organization and every maintainer account, and sign the release tag.

## Reporting a problem in a dependency

If a dependency has a vulnerability that affects Authward, report it the same way as a bug
in Authward itself. See [SECURITY.md](../../SECURITY.md).
