# 0011: Passwords and single-use tokens

- Status: Accepted, with the hashing settings changed by [0014](0014-password-hashing-cost.md)
- Date: 2026-12-20

## Context

Email and password sign-in must run on every runtime, including Cloudflare Workers, which
have Web Crypto but no `node:crypto`. Password hashes must hold up if the database leaks,
and no endpoint may reveal whether an email has an account.

## Decision

- Email and password live in core, like sessions. The endpoints are always registered and
  answer `FEATURE_DISABLED` until `emailAndPassword.enabled` is true.
- The default hasher is scrypt in pure TypeScript: PBKDF2-SHA-256 from Web Crypto around
  Salsa20/8 ROMix, checked against the RFC 7914 test vectors. Settings `N=2^14, r=8, p=1`,
  a 16-byte salt and a 32-byte key, about 16 MB and 250 ms. Passwords are NFKC normalized.
- Hashes are stored as PHC strings (`$scrypt$ln=14,r=8,p=1$salt$hash`), so settings can
  change later. A hash with older settings is upgraded at the next sign-in.
- Apps can pass their own `PasswordHasher`, for example Argon2id from `node:crypto`
  (Node.js 24.7+) or `@node-rs/argon2`. On the Workers free plan (10 ms CPU), use a paid
  plan or a hasher that runs elsewhere.
- Unknown emails get a dummy verify against a cached dummy hash, so a wrong password and an
  unknown email take the same time and give the same error. Sign-up with required
  verification answers the same for a taken email. Reset and resend answer the same.
- Email links use 256-bit random tokens. Only a SHA-256 hash is stored in `verification`,
  under `purpose:subject`. Issuing a token deletes the earlier one for the same subject,
  and a token is deleted when used, so each link works once. Only the request whose delete
  removed the row wins a race.
- Optional checks on new passwords: a 0–4 strength score, the last N passwords, and Have I
  Been Pwned with k-anonymity and padding. The leak check fails open with a warning, so an
  outage of that service cannot stop sign-ups.
- Email callbacks are wrapped: an error is logged, never thrown, so a response never shows
  whether an email was sent.
- Changing the email or deleting the account needs the current password or a session newer
  than `session.freshAge` (10 minutes since our internal OWASP ASVS self-review). Changing or
  resetting the password rotates the session.

## Consequences

- Core has no dependency for hashing, and the same code runs on every runtime.
- scrypt in TypeScript is slower than native code. The settings are a trade-off for
  Workers; Node.js apps that want more can plug in Argon2id.
