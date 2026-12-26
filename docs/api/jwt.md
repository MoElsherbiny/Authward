# JWT and JWKS

`@authward/jwt` gives the signed-in user a short-lived JWT, and publishes the public keys
as a JWKS, so your other services can check who is calling without a database, a shared
secret or a call to the auth server.

A JWT is a signed token that carries claims about the user. A JWKS is the list of public keys that
such tokens are checked with.

```bash
pnpm add @authward/jwt
```

```ts
import { createAuth } from '@authward/core'
import { jwt } from '@authward/jwt'

export const auth = createAuth({
  // ...
  plugins: [
    jwt({
      audience: 'https://api.example.com', // default: the issuer
      expiresIn: 15 * 60, // seconds; default 15 minutes, at most 1 day
      algorithm: 'ES256', // or 'EdDSA' or 'RS256'
    }),
  ],
})
```

Then update your database with `npx @authward/cli generate` (Drizzle, Prisma or SQL) or
`npx @authward/cli migrate` (Kysely). It adds a `jwks` table.

## Get a token and send it

```ts
import { createAuthClient } from '@authward/client'
import { jwtClient } from '@authward/jwt/client'
import type { auth } from './auth'

const authClient = createAuthClient<typeof auth>({ plugins: [jwtClient()] })

const { data } = await authClient.token()
if (data)
  await fetch('https://api.example.com/invoices', {
    headers: { authorization: `Bearer ${data.token}` },
  })
```

Ask for a new token when the old one has expired. The API then
[checks it](#checking-tokens-on-another-service).

For services that call your API with no user, see
[Machine-to-machine access](client-credentials.md).

## Routes

| Route                        | Who            | What it does                                          |
| ---------------------------- | -------------- | ----------------------------------------------------- |
| `GET /token`                 | Signed-in user | Returns `{ token }` for the current user              |
| `GET /jwks`                  | Anyone         | Returns `{ keys }`: the public keys, cached 5 minutes |
| `auth.api.signJwt`           | Server only    | Signs a token for any subject, such as a service      |
| `auth.api.verifyJwt`         | Server only    | Returns `{ claims }`, or `{ claims: null }`           |
| `auth.api.rotateSigningKeys` | Server only    | Starts a key rotation, or replaces every key          |

A token always has `iss`, `aud`, `sub` (the user id), `iat`, `exp`, a random `jti` and a
`kid` in its header. By default it also has `email`, `email_verified` and `name`. Change
them with `definePayload`; it can't replace the claims above. A token made while an admin
impersonates a user carries `act: { sub: adminId }`.

```ts
jwt({ definePayload: ({ user }) => ({ role: user.role }) })

const { token } = await auth.api.signJwt({
  body: { subject: 'billing-worker', claims: { scope: 'invoices:read' }, expiresIn: 300 },
})
```

## Checking tokens on another service

```ts
import { createJwtVerifier } from '@authward/jwt/verify'

const verify = createJwtVerifier({
  jwksUrl: 'https://example.com/api/auth/jwks',
  issuer: 'https://example.com',
  audience: 'https://api.example.com',
  algorithms: ['ES256'], // default
})

const claims = await verify(token) // null when the token is not valid
```

`issuer` and `audience` must match the token's. By default both are your `baseURL`. With
`oidcProvider` on, the default issuer is `baseURL` plus your `basePath`, such as
`https://example.com/api/auth`, for these tokens too. Set `algorithms` when `jwt()` uses another
`algorithm` than `ES256`.

When the JWKS can't be fetched it throws `JwksUnavailableError`, because nobody can say then
whether the token is valid. Answer 503, not 401, and use `onError` to log it.

`typ` says which tokens to take, one or a list: `'JWT'` (the default) for the tokens on this page,
`'at+jwt'` for access tokens of the [OpenID Connect provider](oidc-provider.md) and `'client+jwt'` for
[machine clients](client-credentials.md).

The verifier fetches the JWKS once, caches it, and fetches again when a token names a key
it hasn't seen. It checks the signature, the algorithm, `iss`, `aud` and `exp`, with 5
seconds of clock tolerance. It refuses a plain `http:` JWKS URL unless you set
`allowInsecureUrl` for local development. It needs only `jose`, so it runs on Node,
Cloudflare Workers, Deno and Bun. For an API or MCP server, `createResourceGuard()` from
`@authward/jwt/resource` wraps it with Bearer parsing, scope checks and the right `401` and
`403` answers. See [Agent and MCP sign-in](mcp.md).

## Options

All times are in seconds.

| Option              | Default                           | What it does                                              |
| ------------------- | --------------------------------- | --------------------------------------------------------- |
| `issuer`            | `baseURL`                         | The `iss` claim. With `oidcProvider`, `basePath` is added |
| `audience`          | the issuer                        | The `aud` claim, one or up to 10                          |
| `expiresIn`         | `900`                             | How long a token lasts, from 30 to one day                |
| `algorithm`         | `'ES256'`                         | Or `'EdDSA'` or `'RS256'`                                 |
| `definePayload`     | `email`, `email_verified`, `name` | Your own claims                                           |
| `rotateEvery`       | 30 days                           | How often a new key takes over, from 1 to 365 days        |
| `gracePeriod`       | 1 day                             | How long an old key stays published, up to 30 days        |
| `clientCredentials` | off                               | Tokens for [machines](client-credentials.md)              |
| `oidcProvider`      | off                               | Makes your app a [sign-in provider](oidc-provider.md)     |

## Keys

- The first token makes an ES256 key pair. The private key is sealed with your app secret
  (AES-GCM) before it is stored, and never leaves the server.
- A new key takes over every 30 days (`rotateEvery`). It is in the JWKS for an hour before it
  signs, so a cached JWKS never lacks it. The old key stays there for the grace period
  (`gracePeriod`, default 1 day, never shorter than `expiresIn` or the provider's
  `idTokenExpiresIn`), so tokens it signed keep working until they expire. Then it is deleted.
- The opened key is kept in memory for a minute, so most tokens cost no database read.
- `rotateSigningKeys({ body: {} })` starts a rotation now. After a leak,
  `rotateSigningKeys({ body: { revoke: true } })` deletes every key and makes a new one. All
  tokens signed before stop working wherever the new JWKS is read, and other servers of your app
  may sign with a deleted key for up to a minute.
- A key sealed with a secret this app doesn't have is skipped with a warning, and a new one is
  made when none can be opened. Keep the old secret in `previousSecrets` when you change it, and
  give each deployment its own database.

## Revocation

A JWT is checked without calling the auth server, so revoking a session does not stop its
tokens until they expire. Keep `expiresIn` short, and use `getSession` or an API key where
a change must take effect at once.

## Bearer sessions

To send the session itself as a header instead of a cookie, turn on `session.bearer` in
core. See [Sessions, cookies and CSRF](sessions.md#bearer-tokens).

## OpenID Connect provider

The `oidcProvider` option makes your app a sign-in provider for other apps and AI agents. See
[OpenID Connect provider](oidc-provider.md).

## Security

- **Encrypted private keys.** Signing private keys are sealed with AES-GCM under a key derived from
  `AUTH_SECRET` before storage and never leave the auth server. Keep retired secrets in
  `previousSecrets` and run `npx @authward/cli reseal` when rotating `AUTH_SECRET`.
- **Strict claim and algorithm checks.** `createJwtVerifier` enforces explicit algorithm allowlists
  (`ES256`, `EdDSA` or `RS256`), `iss`, `aud`, `exp` and `typ` (`JWT`, `at+jwt` or `client+jwt`),
  and rejects plain `http:` JWKS URLs unless `allowInsecureUrl` is explicitly set.
- **Short lifetimes for stateless tokens.** Because resource servers verify JWTs locally against
  JWKS, revoking a user session does not invalidate issued JWTs until they expire. Keep `expiresIn`
  short (default 15 minutes) and use `rotateSigningKeys({ body: { revoke: true } })` after a key
  compromise.
- **Reserved claims protected.** `definePayload` cannot override `iss`, `aud`, `sub`, `iat`, `exp`
  or `jti`. Impersonated sessions carry `act: { sub: adminId }`.

## Related pages

- [Machine-to-machine access](client-credentials.md): OAuth client credentials tokens (`client+jwt`)
- [OpenID Connect provider](oidc-provider.md): issuing tokens to third-party apps
- [Agent and MCP sign-in](mcp.md): `createResourceGuard()` for APIs and MCP servers
- [Security incident runbooks](../security/runbooks.md#emergency-jwks-key-compromise): rotating a compromised signing key
