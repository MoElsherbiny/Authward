# @authward/jwt

`@authward/jwt` lets your other services check who is signed in, without calling your auth server or
your database. It issues short-lived JSON Web Tokens (JWTs) and publishes the public keys that
verify them.

## Install

You need Node.js 22.18 or later. The code uses only web-standard APIs, so it can also run on Bun,
Deno and Cloudflare Workers: see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). The
[compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/jwt @authward/core
# or
npm install @authward/jwt @authward/core
```

## Quick start

1. Add the plugin on the auth server:

```ts
// auth.ts
import { createAuth } from '@authward/core'
import { jwt } from '@authward/jwt'

export const auth = createAuth({
  // ...
  plugins: [jwt({ audience: 'https://api.example.com' })],
})
```

2. Create the tables for the signing keys:

```bash
npx @authward/cli generate   # Drizzle and Prisma. With Kysely, run `migrate`
```

3. Install `@authward/jwt` in the other service too, and check the token there. It needs only the
   address of the public keys:

```ts
import { createJwtVerifier } from '@authward/jwt/verify'

const verify = createJwtVerifier({
  jwksUrl: 'https://example.com/api/auth/jwks',
  issuer: 'https://example.com',
  audience: 'https://api.example.com',
})

export async function claimsOf(request: Request) {
  const token = request.headers.get('authorization')?.replace(/^Bearer /i, '')
  return token ? await verify(token) : null // null when invalid; throws when the keys can't be read
}
```

A signed-in user gets a token from `/api/auth/token`. A token stays valid until it expires, even
after sign-out, so keep its lifetime short.

## What's included

- `@authward/jwt` has the `jwt()` plugin. It serves `/token` and `/jwks`, and adds `signJwt`,
  `verifyJwt` and `rotateSigningKeys` for your server only.
- The `oidcProvider` option turns your app into an OpenID Connect provider that other apps sign in
  with, and `clientCredentials` gives tokens to machines. Both are off until you set them.
  `wellKnownHandler()` serves their discovery documents from the root of your site.
- `@authward/jwt/verify` has `createJwtVerifier()`, for services with no database and no shared
  secret.
- `@authward/jwt/resource` has `createResourceGuard()` and `protectedResourceMetadataUrl()`, for MCP
  servers and other APIs that follow RFC 9728.
- `@authward/jwt/client` has `jwtClient()`, the client plugin.

## Documentation

- [JWT and JWKS](https://authward.buildwithsherbo.com/docs/plugins/jwt)
- [JWT reference](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/jwt.md)
- [OpenID Connect provider](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/oidc-provider.md)
- [Machine-to-machine tokens](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/client-credentials.md)
- [Agent and MCP sign-in](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/mcp.md)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
- [Contributing](https://github.com/MoElsherbiny/Authward/blob/main/CONTRIBUTING.md)

## License

MIT
