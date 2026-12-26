# 0003: Ship ES modules only

- Status: Accepted (Amended 2026-12-23)
- Date: 2026-12-20

## Context

Every supported runtime and bundler loads ES modules, and Node.js 22 and newer can
`require()` ES modules. Shipping CommonJS too doubles the build output and risks loading
two copies of a package.

## Decision

Every package is `"type": "module"` and ships ES modules with type declarations, built by
tsdown. By default, each package exposes one root entry point (`.`) declared in `exports`.

### Amendment (2026-12-23): Approved subpath exports

Packages may declare a small, intentional set of subpath exports in `package.json` `exports`
(and matching `jsr.json` `exports` where applicable) when splitting optional capabilities keeps
tree-shaking, runtime boundaries, or framework bindings clean:

- **Optional runtime/framework adapters inside a package:** `@authward/client/{react,vue,svelte,solid}`,
  `@authward/desktop/electron`, `@authward/jwt/{verify,resource}`.
- **Optional provider registries, storage & UI assets:** `@authward/core/social-providers`,
  `@authward/core/redis`, `@authward/ui-core/styles.css`, `@authward/ui-core/tailwind.css`, and
  UI locale bundles (`@authward/ui-core/locales/de`, `@authward/ui-core/locales/es`,
  `@authward/ui-core/locales/fr`, `@authward/ui-core/locales/pt`).

Deep imports into unexported `src/` or `dist/` paths remain forbidden and are blocked by Node's
`exports` map and verified by `pnpm check:pack` and `pnpm check:size`.

## Consequences

Smaller packages, one module graph, and clean tree-shaking for browser and edge bundles.
Every declared subpath is individually verified by `pnpm check:pack`, `pnpm check:runtime`
(for neutral packages), and `pnpm check:size` (for browser entries). Projects stuck on old
CommonJS tooling must upgrade or use dynamic `import()`.
