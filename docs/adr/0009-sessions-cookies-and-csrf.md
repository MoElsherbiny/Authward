# 0009: Sessions, cookies and CSRF

- Status: Accepted
- Date: 2026-12-20

## Context

A session must survive a leak of the session table, end straight away when it is revoked,
and never be usable from another site. It must also work on every runtime, with or without
a fast key-value store, and for `auth.api` calls that have no HTTP request.

## Decision

- Session tokens are 256 bits from `crypto.getRandomValues`. Only their SHA-256 hash is
  stored, so a copy of the table cannot be turned back into a working cookie.
- The cookie holds the token signed with HMAC-SHA-256, using a key derived for cookies only.
  It is `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` with the `__Secure-` prefix on
  HTTPS. A tampered or stale cookie is cleared.
- Sessions last 7 days and are extended by a day's worth once a day (`expiresIn`,
  `updateAge`). A new token is issued on sign-in and on password or role changes.
- An optional cookie cache, off by default, stores a signed copy of the session for up to
  5 minutes. A revoke can take up to that long to reach requests that use it. Endpoints that
  need a signed-in user always skip it.
- Sessions can live in the database, in a secondary key-value store, or in both. With
  storage only, database hooks for the `session` model do not run.
- Every state-changing request must come from `baseURL` or a trusted origin, read from
  `Origin`, then `Referer`. A request with neither is refused if it carries cookies, unless
  `Sec-Fetch-Site` says it is same-origin. `auth.api` calls with no request are not checked.
- No proxy header is trusted for the client IP unless the app lists it in
  `advanced.ipAddressHeaders`. The last address in the header is used.

## Consequences

Revoking works on the next request, except within the cookie-cache window when the cache is
turned on. Apps behind a proxy must name its IP header to record client addresses. Session
ids, not tokens, are used to revoke a session, so tokens never leave the cookie.

## Later changes

- After our internal OWASP ASVS self-review, cookies on HTTPS use the `__Host-` prefix, which
  also forbids a `Domain`, so a subdomain can't plant or overwrite them. Cookies shared with
  `crossSubDomainCookies` keep `__Secure-`.
- Sessions also have an absolute lifetime, `session.maxLifetime` (default 30 days): sliding
  refresh never extends a session past it.
