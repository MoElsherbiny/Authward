/**
 * The client plugin for `createAuthClient({ plugins: [samlClient()] })`.
 * @module
 */

/** The shape `@authward/client` accepts as a plugin. */
export interface SamlClientPlugin {
  readonly id: 'saml'
  readonly pathMethods: Readonly<Record<string, 'GET' | 'POST'>>
  readonly sessionRoutes: readonly string[]
}

/** For `saml`: `authClient.signIn.saml` posts and answers the identity provider's URL to follow. */
export function samlClient(): SamlClientPlugin {
  return {
    id: 'saml',
    pathMethods: { '/sign-in/saml': 'POST', '/saml/logout': 'POST' },
    sessionRoutes: ['/saml/logout'],
  }
}
