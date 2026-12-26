# 0015: Headless UI core and 6-framework parity

- Status: Accepted
- Date: 2026-12-23

## Context

Supporting prebuilt authentication screens across React, Vue, Solid, Svelte 5, Angular, and
React Native / Expo creates high risk of behavioral, accessibility, and security drift (such as
inconsistent redirect validation, unsafe link handling, missing RTL support, or diverging form
validation) if each framework package re-implements flow logic independently.

## Decision

1. **Single headless core (`@authward/ui-core`):** All flow state machines (sign-in, sign-up,
   password reset, MFA/passkey, account settings, organizations, API keys), password strength
   estimation (aligned with `@authward/core`), `safeRedirect` and `safeLinkHref` sanitization,
   theme token filtering, CSS stylesheets/Tailwind presets, and English/Arabic RTL message
   catalogs live once in `@authward/ui-core`.
2. **Thin framework renderers:** `@authward/react-ui`, `@authward/vue-ui`,
   `@authward/solid-ui`, `@authward/svelte-ui`, `@authward/angular-ui`, and
   `@authward/native-ui` are thin view bindings over `ui-core` state machines and tokens.
3. **Automated parity & accessibility gates:**
   - `@authward/react-ui` serves as the reference DOM structure (and gallery snapshot source).
   - Cross-framework parity tests verify that Vue, Solid, Svelte, and Angular emit equivalent
     markup, labels, and ARIA attributes to React.
   - `axe-core` tests enforce WCAG 2.2 AA accessibility across screens.
4. **Copy-to-own support:** `npx @authward/cli ui add` copies screen sources into an app's
   codebase with strict path-traversal guards (`assertSafePath`) for teams needing full
   customization.

## Consequences

Security fixes (such as control-character rejection in `safeLinkHref` or password strength
alignment) and new flows land once in `ui-core` and propagate immediately to all six frameworks.
Browser bundle budgets in `tooling/size-check/budgets.json` keep each renderer lightweight.
