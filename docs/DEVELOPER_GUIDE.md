# Developer Guide

This is the handbook for the repository's tools, with checklists for the larger changes: a new
package, endpoint, plugin, error code or security event. Come here when a `pnpm check:*` command needs
explaining, or when you are about to add one of those.

Making your first contribution? Start with [CONTRIBUTING.md](../CONTRIBUTING.md). It covers setup, the
workflow and pull requests.

## 1. Prerequisites & first-time setup

[CONTRIBUTING.md](../CONTRIBUTING.md#set-up-the-project) has the steps. Some work needs more:

| For                                                     | You also need                                                              |
| ------------------------------------------------------- | -------------------------------------------------------------------------- |
| Adapter tests on PostgreSQL, MySQL, SQL Server, MongoDB | Docker. See [Testing](TESTING.md#4-testing-against-real-databases-locally) |
| The sign-in flow on other runtimes                      | Bun or Deno                                                                |
| Browser end-to-end tests                                | Playwright's browsers                                                      |

Set your editor to use the workspace's Biome and TypeScript versions, so it shows the same errors as
`pnpm check`.

## 2. Complete `tooling/*` handbook

`pnpm check` runs the checks below in this order: lint, lines, skills, JSR, reference, links, Knip,
typecheck, tests, build, samples, runtime, size, pack. It stops at the first failure. To save time,
run only the one that covers your change.

| Tool            | Command                | What it catches                                                       |
| --------------- | ---------------------- | --------------------------------------------------------------------- |
| Biome           | `pnpm lint`            | Style and common mistakes. `pnpm lint:fix` repairs most               |
| `line-check`    | `pnpm check:lines`     | A source file over 250 lines                                          |
| `skills`        | `pnpm check:skills`    | An agent skill that no longer matches its README and docs             |
| `jsr`           | `pnpm check:jsr`       | A `jsr.json` that no longer matches its `package.json`                |
| `reference`     | `pnpm check:reference` | An undocumented export, a stale reference page or a wrong sample name |
| `link-check`    | `pnpm check:links`     | A Markdown link to a missing file or heading                          |
| Knip            | `pnpm knip`            | An unused file, export or dependency                                  |
| `reference`     | `pnpm check:samples`   | A code sample that doesn't compile                                    |
| `runtime-check` | `pnpm check:runtime`   | Node-only code in a package that must run everywhere                  |
| `size-check`    | `pnpm check:size`      | A browser entry over its size budget                                  |
| `pack-check`    | `pnpm check:pack`      | A package that would break once installed from npm                    |

`check:samples`, `check:runtime`, `check:size` and `check:pack` read the built packages, so run
`pnpm build` first.

Three commands write generated files. Run the one that fits your change, and commit the result:

| Command               | Run it after you change                                          | It writes                             |
| --------------------- | ---------------------------------------------------------------- | ------------------------------------- |
| `pnpm reference:sync` | JSDoc, an option, endpoint, event or error code, or a peer range | `docs/reference/`, except `errors.md` |
| `pnpm skills:sync`    | A package README or a page in `docs/api`                         | `packages/<name>/skill/`              |
| `pnpm jsr:sync`       | A `package.json`                                                 | `packages/<name>/jsr.json`            |

### `line-check`

It reads every tracked or new source file: TypeScript, JavaScript, Vue, Svelte, Astro and CSS. Split a
long file by topic, not at line 250.

### `reference`

It reads the source of every package and does four things:

- writes the pages in `docs/reference/`: `api`, `options`, `endpoints`, `events`, `error-index` and
  `compatibility`, and `reference.json`
- fails when an export, option, endpoint, event or error code has no description
- checks each `import { ... } from '@authward/...'` and `auth.api.<name>` call in `README.md`, `docs/`
  and `packages/` against the real names
- checks that the files and names cited in the [ASVS checklist](security/asvs.md) still exist

`pnpm check:samples` goes further and compiles every `ts` and `tsx` sample.
[Code samples](TESTING.md#code-samples) says what a sample may leave out.

### `link-check`

It checks relative links and links to this repository on GitHub, in every tracked or new Markdown file,
including the `#heading` part. It doesn't open other websites. If you rename a heading, it lists the
links that pointed there.

### `skills`

A skill is a set of Markdown files that teaches an AI coding agent to use a package. Each one is built
from the package's README and the `docs/api` pages listed for it in `tooling/skills/packages.mjs`.

### `runtime-check`

It scans the built JavaScript of every package whose `tsdown.config.ts` says `platform: 'neutral'`.
An entry made for Node.js on purpose, such as `packages/desktop/dist/electron.js`, is listed in
`tooling/runtime-check/cli.mjs`.

### `size-check`

The budgets are gzipped bytes per entry, in `tooling/size-check/budgets.json`. Raise one only with a
reason in the pull request.

### `pack-check`

It packs every package the way npm would, then checks the result as an app would meet it:

1. The manifest is complete, the license and skill are inside, and no secret, test or `.npmrc` file is.
2. Each package is unpacked so that it reaches only what it declares.
3. Every export type-checks under `nodenext` and `bundler`, and loads with `import()` and `require()`.
4. `npx @authward/cli init` creates apps from the packed packages, and most of them run a full sign-in.
   See [Generated setups](TESTING.md#generated-setups).

### Other folders

| Folder                   | What it is for                                                                                        |
| ------------------------ | ----------------------------------------------------------------------------------------------------- |
| `tooling/tsconfig`       | The strict TypeScript settings every package extends (`@authward/tsconfig/base.json`)                 |
| `tooling/ci`             | Scripts that both CI systems share, and [the peer version test](TESTING.md#lowest-supported-versions) |
| `tooling/database-tests` | Creates every plugin's tables on each database and uses them                                          |
| `tooling/ui-tests`       | Tests that all the UI kits share                                                                      |
| `tooling/gallery`        | `pnpm gallery:export <out.json>` exports the React screens for the documentation site                 |
| `tooling/release`        | Bootstraps npm trusted publishing for new packages ([RELEASING.md](../RELEASING.md))                  |

## 3. Contributor checklists

Each ends with `pnpm check`. Open an issue before a new feature, as
[CONTRIBUTING.md](../CONTRIBUTING.md#before-you-start) explains.

### Adding a new package

1. Copy the layout of a similar package, such as `packages/memory`: `package.json`, `tsconfig.json`,
   `tsdown.config.ts`, `vitest.config.ts`, `LICENSE`, `README.md`, `src/` and `test/`.
2. In `tsdown.config.ts`, set `platform: 'neutral'` unless the package needs Node.js. Add a neutral
   package to the `noNodejsModules` list in `biome.json`.
3. In `package.json`:
   - set `type`, `sideEffects`, `license`, `engines.node`, `repository.directory`, `files`,
     `publishConfig`, `homepage`, `bugs` and `keywords`
   - in `exports`, put `types` first, give each entry a `default`, and export `./package.json`
   - use `workspace:^` for the Authward packages it depends on
   - follow [RELEASING.md](../RELEASING.md#bootstrapping-npm-trusted-publishing-for-new-packages)
     to register npm OIDC trusted publishing before publishing the new package
4. Write the README with the headings in
   [Writing documentation](community/writing-docs.md#a-package-readme).
5. If it should ship an agent skill, add it to `tooling/skills/packages.mjs` and `"skill"` to `files`.
6. If it runs in browsers, add its entries to `tooling/size-check/budgets.json`.
7. Run `pnpm install`, `pnpm jsr:sync`, `pnpm skills:sync` and `pnpm reference:sync`.
8. Add it to the package lists in `README.md` and `AGENTS.md`, and add a changeset
   (`pnpm changeset`).

### Adding a new endpoint

1. Write the failing tests first, over HTTP (`auth.handler`) and from the server (`auth.api`). Cover
   bad input, a signed-out caller, a caller without permission and a request from another site.
2. Define it with `createEndpoint(path, options, handler)`. Give it a `method` and a schema for its
   `body` or `query`. Set `serverOnly: true` if a browser must never reach it.
3. Write JSDoc on the endpoint. It becomes its line in the reference.
4. If it guesses or spends a secret, or sends a message, add a rate-limit rule.
5. If it signs someone in, finish through `completeSignIn`, so bans and two-factor apply. If it uses
   something up, claim it with one conditional write.
6. Describe it in the matching page of `docs/api/`, then run `pnpm reference:sync` and
   `pnpm skills:sync`.

### Adding a new plugin

1. Follow [Build a plugin](guides/build-a-plugin.md) and give it a unique `id`.
2. Mark sensitive fields on the user or session `input: false` and `returned: false`.
3. In an event listener, read the second argument, `(event, context)`. Don't keep the context in a
   variable outside it.
4. If it stores encrypted values or keyed hashes, name the columns in `sealed` or `keyed`, so a secret
   rotation covers them.
5. Declare its error codes in `$ERROR_CODES`, and add each one as below.
6. Write its page in `docs/api/`, list the page in `tooling/skills/packages.mjs`, then run
   `pnpm reference:sync` and `pnpm skills:sync`.
7. Add its tables to `tooling/database-tests/test/setup.ts`, and its flows to the
   [threat model](security/threat-model.md).

### Adding a new error code

1. For core, add the code, its status and its message to
   `packages/core/src/domain/error-codes.ts`. For a plugin, add it to `$ERROR_CODES`. The message must
   not reveal a secret, or whether an account exists.
2. Add a section to `docs/reference/errors.md`: an `<a id="my-code"></a>` line, a `## MY_CODE`
   heading, the status and message, and what the reader should do.
3. Run `pnpm reference:sync`.

### Adding a new security event

1. For core, add the name to `AuthEventType` in `packages/core/src/events/types.ts`. A plugin can emit
   its own names without that.
2. Emit it with `emitEvent(ctx, { type, userId, detail })`. Never put a password, token, cookie or full
   email address in `detail`.
3. Describe it in one sentence in `tooling/reference/events.json`, then run `pnpm reference:sync`.
4. Test that the event is emitted, and that `detail` holds nothing secret.

## Related pages

- [Architecture](ARCHITECTURE.md): the layers and the request pipeline
- [Testing](TESTING.md): the kinds of tests and how to run them
- [Troubleshooting](TROUBLESHOOTING.md#part-2-contributors): what to do when a check fails
- [Releasing](../RELEASING.md): for maintainers
