# Agent and MCP sign-in

Let AI agents call your API or MCP server for a user, with that user's permission. MCP is the Model
Context Protocol, which AI apps use to reach outside tools. Agents sign users in with the same
[OpenID Connect provider](oidc-provider.md) as any other app, and then call your server with the
access token. Authward covers both ends:

- **The auth server**: `jwt({ oidcProvider: { resources } })` lists the APIs that agents may ask
  for. Agents identify themselves with a metadata document (`clientIdMetadata`), or register
  themselves (`dynamicRegistration`), and use PKCE like any public app.
- **The API**: `createResourceGuard()` from `@authward/jwt/resource` serves OAuth protected
  resource metadata (RFC 9728) and checks Bearer tokens. It needs only your public JWKS: no
  database, no secret and no Authward server code, so it runs in any Worker or Node server.

This follows the MCP authorization spec of 2026-07-28:

1. The MCP server answers 401 with a link to its metadata, and the client finds your auth server
   there.
2. The client sends the URL of its metadata document as its client id, and signs the user in with PKCE
   and the `resource` parameter.
3. It calls the MCP server with a token whose audience is that server.

That spec deprecates dynamic registration but keeps it for older clients, so turn on both while you
need to.

## The auth server

```ts
import { createAuth } from '@authward/core'
import { jwt } from '@authward/jwt'

export const auth = createAuth({
  // ...
  baseURL: 'https://example.com',
  plugins: [
    jwt({
      oidcProvider: {
        loginPage: '/sign-in',
        consentPage: '/consent',
        scopes: ['notes:read', 'notes:write'],
        resources: ['https://mcp.example.com/mcp'],
        clientIdMetadata: { scopes: ['openid', 'notes:read'] },
        dynamicRegistration: { scopes: ['openid', 'notes:read'] },
      },
    }),
  ],
})
```

Then update your database with `npx @authward/cli generate` (Drizzle, Prisma or SQL) or
`npx @authward/cli migrate` (Kysely). You also need the sign-in and consent pages: the [prebuilt
UI](ui.md#hosted-pages) has them, and [OpenID Connect provider](oidc-provider.md) says how to build
your own.

The issuer is `https://example.com/api/auth`: your `baseURL` with the `basePath`. MCP clients look
for its metadata at three addresses and find it at the last,
`https://example.com/api/auth/.well-known/openid-configuration`. Serve the first ones too with
`wellKnownHandler` (see [Issuer and discovery](oidc-provider.md#issuer-and-discovery)), as some
clients try only those.

If a client can use neither way, add it yourself with `createOidcClient` and give its user the
client id. A client that comes back to a scheme of its own without a dot, such as `cursor://`,
also needs `appSchemes: ['cursor']`.

## The MCP server or API

```ts
import { createResourceGuard } from '@authward/jwt/resource'

const guard = createResourceGuard({
  resource: 'https://mcp.example.com/mcp',
  issuer: 'https://example.com/api/auth',
  jwksUrl: 'https://example.com/api/auth/jwks',
  scopes: ['notes:read', 'notes:write'],
  resourceName: 'Notes',
})

export default {
  async fetch(request: Request): Promise<Response> {
    if (new URL(request.url).href === guard.metadataUrl) return guard.metadataResponse()
    const result = await guard.check(request, ['notes:read'])
    if (!result.ok) return result.response
    return handleMcp(request, result.claims.sub) // your MCP server, with the user's id
  },
}
```

To check it, call the server with no token. The answer should be 401 with a `WWW-Authenticate`
header, and the `resource_metadata` address in it should answer with JSON that names your auth
server:

```sh
curl -i https://mcp.example.com/mcp
curl https://mcp.example.com/.well-known/oauth-protected-resource/mcp
```

| Option             | Default                                                              | What it does                                 |
| ------------------ | -------------------------------------------------------------------- | -------------------------------------------- |
| `resource`         | required                                                             | This API's URL. Tokens must name it in aud   |
| `issuer`           | required                                                             | Your auth server's issuer                    |
| `jwksUrl`          | required                                                             | Your auth server's `/jwks` route             |
| `scopes`           | none                                                                 | Listed in the metadata                       |
| `resourceName`     | none                                                                 | A name clients may show                      |
| `metadataUrl`      | `/.well-known/oauth-protected-resource`, then the path of `resource` | Where the metadata is served                 |
| `algorithms`       | `['ES256']`                                                          | Accepted signing algorithms                  |
| `typ`              | `'at+jwt'`                                                           | Token types. Add `'client+jwt'` for machines |
| `claimProof`       | this process's memory                                                | Remembers used DPoP proofs across servers    |
| `onError`          | none                                                                 | Called when the JWKS can't be fetched        |
| `clockTolerance`   | `5`                                                                  | Seconds of clock skew, 0 to 60               |
| `allowInsecureUrl` | `false`                                                              | Allows `http:` for local development only    |

`check()` answers:

- `{ ok: true, claims, scopes }` for a valid token for this API that holds every scope you asked.
- 401 with `WWW-Authenticate: Bearer scope="...", resource_metadata="..."` when no token was sent.
- 401 with `error="invalid_token"` for a token that is expired, badly signed, from another issuer,
  or meant for another API.
- 403 with `error="insufficient_scope"` and the scopes needed.
- 503 with `Retry-After` when the keys to check the token with can't be fetched. The token may be
  fine, so the client should keep it.

To let machine clients in as well, set `typ: ['at+jwt', 'client+jwt']`, and tell them apart by
`claims.token_use`. They ask for a token for your API with `resource` (see
[Machine-to-machine access](client-credentials.md#a-token-for-one-api)).

## Security

- A token's `aud` must name this API. Tokens issued without `resource`, or for another API, are
  refused, so a token given to one MCP server can't be replayed against another.
- Tokens are read from the `Authorization` header only, never from the URL or a cookie.
- Only `https` URLs are allowed unless you set `allowInsecureUrl`.
- The JWKS is cached and refreshed when a new key id shows up, so key rotation needs no restart.
- The guard never throws for a bad token, so a malformed header can't crash the server.
- Revoking an app stops its refresh token at once. An access token already issued stays valid
  until it expires, so keep `accessTokenExpiresIn` short for agents, or ask
  `/oidc/introspect` when a call must know at once.
- A token bound to a DPoP key is taken only with a fresh proof of that key, once. With several
  servers, share used proofs through `claimProof`, or one can be used again at another server.
- The metadata answers every site (`Access-Control-Allow-Origin: *`), for clients in a browser. CORS
  for the API itself is up to you.

## Related pages

- [OpenID Connect provider](oidc-provider.md): configuring clients, consent pages, DPoP and scopes
- [JWT and JWKS](jwt.md): `createJwtVerifier` and signing key rotation
- [Machine-to-machine access](client-credentials.md): issuing `client+jwt` tokens for services
