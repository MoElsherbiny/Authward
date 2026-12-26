# 0014: Password hashing cost

- Status: Accepted
- Date: 2026-12-23
- Changes: the hashing settings in [0011](0011-passwords-and-single-use-tokens.md)

## Context

The first default, scrypt with `N=2^14, r=8, p=1`, is below the OWASP Password Storage Cheat
Sheet minimum. OWASP lists settings of equal strength, from `N=2^17, r=8, p=1` (128 MiB) down
to `N=2^14, r=8, p=5` (16 MiB). Cloudflare Workers give an isolate 128 MB in all, so 128 MiB
per hash is not possible there. The TypeScript scrypt also ran on the main thread, so a burst
of sign-ins blocked every other request.

## Decision

- The default becomes `N=2^14, r=8, p=5`: OWASP's minimum at the memory Workers can afford.
- `scrypt` uses the runtime's native scrypt, found at run time through
  the runtime's getBuiltinModule hook, on Node.js 22.3 and later, Bun, Deno and Workers
  with `nodejs_compat`. It runs off the main thread and is about six times faster. Elsewhere
  the TypeScript version runs. A test checks that both give the same bytes.
- Hashes made with `p=1` are upgraded at the next successful sign-in through `needsRehash`.
- Argon2id stays available through a custom `PasswordHasher`, as 0011 describes.

## Consequences

- A sign-in costs about 150 ms of hashing with native scrypt, and about 1.2 s with the
  TypeScript fallback. Workers apps should turn on `nodejs_compat`.
- Rate limits matter more: each password attempt costs the server more than before, which
  also raises the cost of credential stuffing for an attacker.
