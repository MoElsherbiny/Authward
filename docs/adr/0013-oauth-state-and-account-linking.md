# 0013: OAuth state and account linking

- Status: Accepted
- Date: 2026-12-20

## Context

Social sign-in hands the browser to another site and takes it back. The return trip is
where most OAuth attacks happen: forged or replayed callbacks, login CSRF, stolen codes,
mixed-up providers and account takeover through an unverified email at a provider.

## Decision

- Each sign-in stores its state twice: an encrypted, short-lived cookie in the browser and a
  hashed, single-use verification row on the server, both kept for ten minutes. The callback
  needs both to match and deletes the row first, so a state works once, in the browser that
  started it, for the provider it named.
- PKCE with S256 is sent to every provider, OpenID or not. OpenID providers also get a nonce,
  checked against the ID token.
- ID tokens are checked against the provider's published keys. Only RS256, ES256 and EdDSA
  are accepted. Keys are cached, and an unknown key id triggers one refetch, so key rotation
  works and a forged key id cannot cause a fetch storm.
- Discovery documents must use HTTPS (HTTP only on localhost) and their issuer must match
  the configured one.
- A new provider account joins an existing user by email only when the provider is trusted
  and both sides say the email is verified. Linking from a signed-in session checks at the
  callback that the same user is still signed in.
- Providers that post the callback as a form (Apple) get a `POST` callback that answers with
  a 303 to the `GET` callback. That endpoint skips the origin check, because the browser
  sends the provider's origin, and the state check still guards it.
- Provider tokens are sealed with AES-GCM under a key derived from the secret before they
  are stored, and they never appear in account lists.
- Callback failures redirect with a lower-case `error` code and never echo provider text.

## Consequences

- A lost state cookie means the user starts again; there is no fallback.
- Tokens cannot be read straight from the database, so other services must go through
  `getAccessToken`.
- Rotating the secret without listing the old secret in `previousSecrets` makes stored provider
  tokens unreadable (refresh fails with `TOKEN_REFRESH_FAILED`, and the user signs in again).

## Later changes

- Zero-downtime key rotation is supported via `previousSecrets` (or `AUTH_PREVIOUS_SECRETS`) and
  `npx @authward/cli reseal`, which re-encrypts stored provider tokens and other sealed columns
  under the new secret before the retired secret is dropped.
