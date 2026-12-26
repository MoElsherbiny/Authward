# 0012: The sign-in gate and risk scoring

- Status: Accepted
- Date: 2026-12-20

## Context

Two-factor, trusted devices and risk checks all want a say in the same password sign-in.
Each must work alone, and together they must agree: a trusted device should skip two-factor,
and a risky sign-in from a user without two-factor still needs some challenge.

## Decision

- Core runs a sign-in gate after the password check and before the session starts. Plugins
  join through `signIn` with four stages: `inspect`, `assess`, `challenges` and `onSuccess`.
- `inspect` runs for every plugin before any `assess`, so facts such as `trustedDevice` are
  set no matter the plugin order.
- Each `assess` answers `allow`, `challenge` or `block`. The strictest wins. A challenge
  returns `{ challenge, methods }` and a pending challenge kept for ten minutes, tied to a
  short-lived signed cookie. Five wrong codes end it (`CHALLENGE_LOCKED`).
- When a challenge is asked for and no plugin offers a method, the sign-in is blocked, so a
  missing setting never lets a risky sign-in through.
- Risk scoring is additive and explainable: each signal has a fixed weight, the total is
  capped at 100, and every signal is kept in the event detail. No machine learning, so a
  score can be checked by hand. New device needs earlier history and new country needs known
  countries, so a first sign-in after sign-up is not flagged. Sign-up records the device.
- Location comes from a pluggable lookup. The default reads Cloudflare's `request.cf` and
  `cf-ip*` headers, which the edge sets. No geo database ships with the library.
- Plugins share one event bus. The audit log listens to it; it does not wrap endpoints.

## Consequences

- Plugins never call each other. New sign-in checks (passkeys, CAPTCHA, admin bans) plug
  into the same gate.
- `auth.api` sign-ins also pass the gate, so server code cannot skip a block by mistake.
- Without a geo lookup, only the device, failure and reputation signals count.
