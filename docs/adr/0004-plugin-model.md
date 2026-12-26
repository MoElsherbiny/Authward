# 0004: Features are built as plugins

- Status: Accepted (Amended 2026-12-23)
- Date: 2026-12-20

## Context

An auth library grows many features: two-factor, organizations, passkeys, SSO and more.
Putting them all in core makes it large, slow to review and hard to extend.

## Decision

Core holds sessions, email and password, the router and the plugin system. Every other
feature is a plugin built with the same public plugin API that third parties use. A
server plugin can add endpoints, database tables and fields, hooks, rate-limit rules and
typed error codes. A client plugin adds typed methods inferred from its server plugin.

### Amendment (2026-12-23): Core Social OAuth & `$ERROR_CODES` contract

1. **Social OAuth in core:** OAuth 2.0 / OIDC social sign-in (PKCE S256, state/nonce binding,
   RFC 9207 `iss` validation, sealed token storage, and account linking) lives in
   `@authward/core` (with built-in provider definitions exported from
   `@authward/core/social-providers`) because account linking, `account` table schema, and
   sign-in gate integration are foundational across apps. Enterprise SSO (`sso()`), SAML
   (`@authward/saml`), and OIDC Provider (`@authward/jwt`) remain opt-in plugins.
2. **`$ERROR_CODES` contract:** Every plugin that throws plugin-specific `AuthwardError`
   codes MUST declare them on its `$ERROR_CODES` map and document each code in
   `docs/reference/errors.md`, verified by `pnpm check:reference`.
3. **Stateless listeners & startup validation:** Event listeners receive `(event, context)` so
   plugins do not capture mutable module-level auth state, and plugins may provide an optional
   synchronous `validate(resolved)` hook to fail fast at startup on invalid cross-option config.

## Consequences

The plugin API is tested by Authward's own features. Apps load only what they use, while
core covers the universal auth primitives (sessions, email/password, social OAuth) cleanly.
Consistent `$ERROR_CODES` declarations enable automated error documentation and typed client
handling.
