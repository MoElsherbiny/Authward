# 0016: AI agent skills and source-generated reference docs

- Status: Accepted
- Date: 2026-12-23

## Context

Hand-maintained API reference tables and AI coding-assistant instructions inevitably drift from
source code, causing broken copy-paste snippets, stale endpoint names, and hallucinated imports.
At the same time, running `postinstall` scripts to install agent skills violates our zero-install-script
supply-chain policy.

## Decision

1. **Source-generated reference (`tooling/reference`):** `pnpm reference:sync` parses TypeScript
   exports, JSDoc descriptions, options, endpoints, events, and `$ERROR_CODES` directly from
   package source files to generate
   `docs/reference/{api,options,endpoints,events,error-index,compatibility}.md`
   and `reference.json`. `pnpm check:reference` fails CI if any generated file is stale, if any
   public symbol or error code lacks documentation, or if ANY Markdown file (`README.md`,
   `docs/**/*.md`, `packages/**/*.md`) contains a fenced `import { ... } from '@authward/...'`
   or an `auth.api.<name>(` call that does not match real exports/endpoints.
2. **Compiled per-package AI agent skills (`tooling/skills`):** `pnpm skills:sync` compiles each
   package's `README.md` plus its mapped `docs/api/*.md` reference pages (defined in
   `tooling/skills/packages.mjs`) into `packages/<pkg>/skill/SKILL.md` and
   `packages/<pkg>/skill/references/*.md`, stripping relative links so skills work standalone.
3. **Explicit user opt-in, zero install scripts:** Skills ship inside package tarballs as static
   Markdown files (`"files": ["dist", "skill", "LICENSE"]`). No package runs install scripts;
   developers install or refresh skills explicitly via `npx @authward/cli init` (disable with
   `--no-skills`) or `npx @authward/cli skills add`, or serve docs over MCP via
   `npx @authward/cli mcp`.
4. **Absolute URLs in package READMEs:** Because `packages/*/README.md` renders on npmjs.com,
   JSR, and inside compiled skills, relative `../../` links are prohibited and rejected by
   `pnpm check:pack`.

## Consequences

Documentation, code samples, and AI agent skills are verified on every pull request by
`pnpm check`. Contributors must update source JSDoc, `docs/api/*.md`, `docs/reference/errors.md`,
and package READMEs alongside code changes and run `pnpm reference:sync` and `pnpm skills:sync`.
