# Machine-to-machine access

The OAuth 2.0 client credentials grant (RFC 6749 section 4.4) lets a service, a cron job or a
worker get a short-lived JWT with no user behind it. It is part of `@authward/jwt`, so the
token is checked the same way as a user's: with the public JWKS and no call to the auth server.

```ts
import { createAuth } from '@authward/core'
import { jwt } from '@authward/jwt'

export const auth = createAuth({
  // ...
  plugins: [
    jwt({
      clientCredentials: {
        scopes: ['invoices:read', 'invoices:write'], // the only scopes a client can hold
        resources: ['https://api.example.com'], // APIs a client can get a token for
        expiresIn: 300, // seconds; default 5 minutes, never longer than the JWT expiresIn
        maximumClients: 100, // default 100
      },
    }),
  ],
})
```

Then update your database with `npx @authward/cli generate` (Drizzle, Prisma or SQL) or
`npx @authward/cli migrate` (Kysely). It adds an `oauthClient` table, next to
the `jwks` table of `jwt()`.

To use it: [make a client](#making-a-client), [get a token](#getting-a-token) with its id and
secret, and [check the token](#checking-the-token) in your API.

## Making a client

Clients are managed from your server code only. These routes answer 404 over HTTP.

```ts
const { client, clientSecret } = await auth.api.createOAuthClient({
  body: { name: 'Billing worker', scopes: ['invoices:read'], expiresIn: 90 * 24 * 3600 },
})
// Give client.clientId and clientSecret to the worker now. Only the secret's SHA-256 hash is stored.
```

Here `expiresIn` is how long the client itself works, in seconds, from a minute to five years. Leave
it out for no end date. How long its tokens last is the `expiresIn` of `clientCredentials`.

| Call                      | What it does                                                                            |
| ------------------------- | --------------------------------------------------------------------------------------- |
| `createOAuthClient`       | Makes a client and shows its secret once                                                |
| `listOAuthClients`        | Lists clients, newest first, without their secrets                                      |
| `updateOAuthClient`       | Changes the name, scopes or APIs, or turns the client off and on                        |
| `rotateOAuthClientSecret` | Gives a new secret. The old one stops at once, or after `overlap` seconds, up to a week |
| `deleteOAuthClient`       | Deletes the client                                                                      |

Every call is written to the audit log as an `oauth-client.*` event.

## Getting a token

The client posts a form to `/api/auth/oauth2/token`, with its id and secret in an HTTP Basic
header (preferred) or in the form, never both.

```sh
curl -X POST https://app.example.com/api/auth/oauth2/token \
  -u "$CLIENT_ID:$CLIENT_SECRET" \
  -d grant_type=client_credentials \
  -d scope=invoices:read
```

```json
{ "access_token": "eyJ...", "token_type": "Bearer", "expires_in": 300, "scope": "invoices:read" }
```

Leave out `scope` to get every scope the client holds. A scope it does not hold gives
`invalid_scope`. Errors follow RFC 6749 section 5.2: `invalid_request`, `invalid_client`
(status 401), `unsupported_grant_type`, `invalid_scope` and `invalid_target`, and `invalid_dpop_proof`
for a wrong `DPoP` header. There is no refresh token: the client asks again when the token expires.

When the app is also an [OpenID Connect provider](oidc-provider.md), `/oidc/token` takes the same
request, and discovery lists the grant.

### A token for one API

By default `aud` is the `jwt()` audience. To get a token that only one API takes, give the client
that API and let it ask with `resource`:

```ts
await auth.api.createOAuthClient({
  body: { name: 'Sync', scopes: ['invoices:read'], resources: ['https://api.example.com'] },
})
```

```sh
curl -X POST https://app.example.com/api/auth/oauth2/token \
  -u "$CLIENT_ID:$CLIENT_SECRET" \
  -d grant_type=client_credentials \
  -d resource=https://api.example.com
```

An API the client was not given gets `invalid_target`. `createResourceGuard({ typ: 'client+jwt' })`
checks such a token. A `DPoP` header binds the token to a key, as for the
[provider](oidc-provider.md#pushed-requests-and-dpop).

## Checking the token

The token has `sub` and `client_id` set to the client id, `scope`, and `token_use: 'client'`.
Check it with `createJwtVerifier`, then check the scope:

```ts
import { createJwtVerifier } from '@authward/jwt/verify'

const verify = createJwtVerifier({
  jwksUrl: 'https://app.example.com/api/auth/jwks',
  issuer: 'https://app.example.com', // with oidcProvider on, https://app.example.com/api/auth
  audience: 'https://api.example.com', // the token's aud: the resource, or the jwt() audience
  typ: 'client+jwt',
})

const claims = await verify(token)
if (claims?.token_use !== 'client' || !String(claims.scope).split(' ').includes('invoices:read')) {
  return new Response('Forbidden', { status: 403 })
}
```

Check `token_use` in every API that takes both kinds of token, so a client token is never
read as a user, and a user token never as a client.

## Security

- Secrets are 256 bits. Only their SHA-256 hash is stored, and they are compared in constant
  time, with a stand-in hash for unknown clients.
- A wrong secret, an unknown, disabled or expired client all get the same `invalid_client`.
- The token route takes only form posts, refuses repeated parameters and answers with
  `cache-control: no-store`.
- It is rate-limited to 600 requests a minute for each IP address. Change that with
  `rateLimit.customRules['/oauth2/token']`.
- Turning a client off or deleting it stops new tokens at once. A token it already has works until it
  expires, so keep `expiresIn` short.
- A client can hold only scopes you configured, and can ask only for scopes it holds.
- Failed sign-ins and issued tokens are audit events (`oauth-client.auth-failed`,
  `oauth-client.token-issued`).

## Related pages

- [JWT and JWKS](jwt.md): signing keys, `createJwtVerifier` and key rotation
- [Agent and MCP sign-in](mcp.md): protecting APIs with `createResourceGuard()`
- [API keys](api-key.md): long-lived per-user or per-organization keys checked on your server
- [Security incident runbooks](../security/runbooks.md): rotating a leaked client secret
