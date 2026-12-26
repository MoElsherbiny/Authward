/**
 * `jwtClient()` for `createAuthClient`, so `GET /token`, `GET /jwks` and `GET /oidc/consents` are sent as GET.
 * @module
 */

/** The shape `@authward/client` accepts as a plugin. */
export interface JwtClientPlugin {
  readonly id: string
  readonly pathMethods: Readonly<Record<string, 'GET' | 'POST'>>
}

/** For `jwt`: the routes that are read with GET. */
export function jwtClient(): JwtClientPlugin {
  return { id: 'jwt', pathMethods: { '/token': 'GET', '/jwks': 'GET', '/oidc/consents': 'GET' } }
}
