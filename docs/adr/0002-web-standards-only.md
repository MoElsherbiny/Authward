# 0002: Core uses Web standard APIs only

- Status: Accepted
- Date: 2026-12-20

## Context

Authward must run on Node.js, Bun, Deno, Cloudflare Workers and other edge runtimes, and
inside any framework. Node-only APIs (`node:crypto`, `node:http`, `Buffer`) would tie the
core to one runtime.

## Decision

`@authward/core`, `@authward/client` and `@authward/plugins` use only Web standard
APIs: `Request`, `Response`, `Headers`, `URL`, `fetch`, `crypto.subtle`,
`crypto.getRandomValues`, `TextEncoder` and `TextDecoder`. A Biome rule
(`noNodejsModules`) fails the build on any `node:` import in those packages.

Runtime-specific code lives in thin integration packages such as `@authward/node`.

## Consequences

The same core runs everywhere. Some features need pure TypeScript versions of things Node
provides, for example scrypt for password hashing, with an optional faster Node.js path.
