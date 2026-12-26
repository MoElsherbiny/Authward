# Contributing to Authward

Thank you for helping. Every size of contribution counts: a clearer sentence, a bug report, a
translation, a test or a whole plugin. This page takes you from an idea to a merged pull request.

- [Ways to help](#ways-to-help)
- [Before you start](#before-you-start)
- [Set up the project](#set-up-the-project)
- [Make your change](#make-your-change)
- [Rules the checks enforce](#rules-the-checks-enforce)
- [Open the pull request](#open-the-pull-request)
- [Where to look next](#where-to-look-next)

## Ways to help

| You want to               | Do this                                                                                                     |
| ------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Ask a question            | Start a [discussion](https://github.com/MoElsherbiny/Authward/discussions)                                  |
| Report a bug              | Open a [bug report](https://github.com/MoElsherbiny/Authward/issues/new?template=bug_report.yml)            |
| Report a security problem | **Never in public.** Follow [SECURITY.md](SECURITY.md)                                                      |
| Fix the docs              | Open a pull request directly. [Writing documentation](docs/community/writing-docs.md) has the style         |
| Make a first code change  | Pick a [good first issue](https://github.com/MoElsherbiny/Authward/labels/good%20first%20issue)             |
| Suggest a feature         | Open a [feature request](https://github.com/MoElsherbiny/Authward/issues/new?template=feature_request.yml)  |
| Build a plugin            | See [Build a plugin](docs/guides/build-a-plugin.md) and [plugins we'd like](docs/community/plugin-ideas.md) |
| Support another database  | See [Build an adapter](docs/guides/community-adapter.md)                                                    |

A plugin or adapter can live in your own repository. It doesn't need our approval, and we are glad to
link to it.

## Before you start

- **Small change?** Open a pull request straight away.
- **New feature, new option or changed behaviour?** Open an issue first, so nobody writes code that
  can't be merged. Say what you want to do, and wait for a maintainer to agree.
- **Working on an issue?** Leave a comment, so two people don't do the same work.

Authward protects people's accounts, so some changes need more discussion than their size suggests:
anything that touches cryptography, sessions, cookies, sign-in or a default setting.

## Set up the project

You need [Node.js](https://nodejs.org) 22.18 or newer (24 is best, and `.nvmrc` selects it) and
[pnpm](https://pnpm.io) 10. No database or account is needed.

```bash
git clone https://github.com/<your-name>/Authward.git   # your fork
cd Authward
pnpm install
pnpm build
pnpm --filter @authward/core test
```

If the last command passes, you are ready.

| Folder      | What is in it                                                                |
| ----------- | ---------------------------------------------------------------------------- |
| `packages/` | The 44 packages, one folder each. `core` is the engine; the rest build on it |
| `examples/` | Small apps, and the end-to-end tests that drive them                         |
| `docs/`     | Everything you can read. `docs/reference/` is generated from the code        |
| `tooling/`  | The scripts behind the `pnpm check:*` commands                               |

## Make your change

1. **Create a branch** from `main`, such as `fix/reset-link-expiry`.
2. **Write a test that fails** without your change. Name it after the behaviour, such as
   `rejects a tampered cookie`.
3. **Make it pass** with the smallest clear change.
4. **Run the tests of that package** while you work:

   ```bash
   pnpm --filter @authward/<package> test
   pnpm --filter @authward/<package> typecheck
   ```

5. **Update the docs** that describe what you changed, then the files made from them:

   ```bash
   pnpm reference:sync   # after changing JSDoc, options, endpoints, events or error codes
   pnpm skills:sync      # after changing a package README or docs/api
   ```

6. **Describe the change for users** with `pnpm changeset`, if you changed a package. Write it for
   someone who reads release notes.
7. **Run everything** once before you push:

   ```bash
   pnpm lint:fix
   pnpm check
   ```

`pnpm check` takes several minutes. If a step fails, [Troubleshooting](docs/TROUBLESHOOTING.md) says
how to fix it. If you are stuck, open the pull request as a draft and ask.

## Rules the checks enforce

- **250 lines a file at most.** Split by topic.
- **Web standards only** in packages that run everywhere, such as `core`, `client` and `plugins`. They
  may not import `node:` modules.
- **Strict TypeScript.** No `any`, no `!`, and explicit types on exports.
- **Nothing unused:** no leftover files, exports or dependencies.
- **JSDoc on every export**, because the reference is made from it.
- **Coverage** of at least 90% in `core`, `jwt`, `passkey` and `saml`, and 80% elsewhere.
- **Code samples compile** and links lead somewhere.

Three more that a reviewer looks for:

- Errors are an `AuthwardError` with a stable code. A message never reveals a secret, or whether an
  account exists.
- Tests use `memoryAdapter()`, not a mocked database. Mock only the network, the clock and message
  senders.
- A new dependency needs a good reason. Everyone who installs Authward has to trust it.

### Runtime and JSR checks

Runtime-neutral packages must run anywhere web-standard APIs exist. After changing code or
`package.json` in a neutral package:

- Run `pnpm check:runtime` (after `pnpm build`) to confirm the built output contains no `node:`
  imports or Node-only globals such as `Buffer` or `process`.
- Run `pnpm jsr:sync` after changing `package.json` to keep `packages/<name>/jsr.json` in sync,
  and verify with `pnpm check:jsr`.

### Adding a UI language

To contribute a new built-in language for the prebuilt screens, copy
`packages/ui-core/src/locales/fr.ts`, translate its strings, export the locale from
`packages/ui-core/package.json` and `packages/ui-core/tsdown.config.ts`, and add it to
`packages/ui-core/test/locales.test.ts` (which fails if any message key or `{placeholder}` is
missing).

## Open the pull request

- Keep it to one topic, and fill in the template.
- Use a [Conventional Commits](https://www.conventionalcommits.org/) title, such as
  `fix(core): keep the session when the clock moves back`.
- Say how you tested it. For screens, add a picture.
- You may use AI tools. You are still the author, so read, understand and test every line you send.
  [AGENTS.md](AGENTS.md) has the rules for coding agents.

A maintainer reviews every pull request, and may ask for changes. Push new commits rather than
force-pushing, so the review is easy to follow. When it is approved and the checks pass, a maintainer
merges it. It goes out with the next release.

By contributing, you agree that your work is released under the [MIT licence](LICENSE), and that you
have the right to release it.

## Where to look next

- [Architecture](docs/ARCHITECTURE.md): how a request travels through the code
- [Developer guide](docs/DEVELOPER_GUIDE.md): every tool, and checklists for adding a package,
  endpoint, plugin, event or error code
- [Testing](docs/TESTING.md): the kinds of tests, and how to run them against real databases
- [Decision records](docs/adr/README.md): why things are the way they are
- [Governance](GOVERNANCE.md): who decides, and how to become a maintainer

Everyone here follows the [code of conduct](CODE_OF_CONDUCT.md).
