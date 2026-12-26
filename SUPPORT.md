# Support

## Getting help

- **Docs:** https://authward.buildwithsherbo.com/docs
- **Questions and ideas:** GitHub Discussions, in the Q&A or Ideas category.
- **Bugs:** open an issue with the bug report form. Include the package, version, runtime
  and the smallest code that shows the problem.
- **Security problems:** never in public. See [SECURITY.md](./SECURITY.md).

## Before you ask

1. Run `npx @authward/cli doctor`. It finds the common setup mistakes.
2. Look up the error code in the [error list](docs/reference/errors.md).
3. Read [Troubleshooting](docs/TROUBLESHOOTING.md).

This is a volunteer project, so answers can take a few days. Leave out secrets, tokens, cookies and
real email addresses.

## What is supported

| Line           | Status                                         | Gets                               |
| -------------- | ---------------------------------------------- | ---------------------------------- |
| Latest major   | Active                                         | Features, fixes and security fixes |
| Previous major | Maintenance, for 6 months after the next major | Security fixes and critical fixes  |
| Older          | Unsupported                                    | Nothing                            |

Runtimes: Node.js LTS lines that are still supported upstream (22, 24 and 26 today), the
current Bun and Deno, and Cloudflare Workers. A runtime line is dropped only in a major
release, after its upstream end of life.

## Versioning and deprecations

Authward follows [semantic versioning](https://semver.org). All `@authward/*` packages
share one version.

- A **breaking change** only lands in a major release, with a migration note in the
  changelog and the docs.
- Before an API is removed, it is **deprecated for at least one minor release**: it keeps
  working, its JSDoc says `@deprecated` with the replacement, and the changelog says so.
- **Security fixes** may change behavior in a minor or patch release when the old behavior
  was unsafe. The changelog says what changed and why.
