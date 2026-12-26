import { type AuthPlugin, AuthwardError } from '@authward/core'
import { requireOrganizationRole } from '@authward/plugins'
import { type SamlAcsEndpoint, samlAcsEndpoint } from './acs-endpoint'
import { type SamlCompleteEndpoint, samlCompleteEndpoint } from './complete-endpoint'
import { type SamlConnectionEndpoints, samlConnectionEndpoints } from './connection-endpoints'
import { SAML_ERROR_CODES } from './errors'
import { type SamlLogoutEndpoints, samlLogoutEndpoints } from './logout-endpoints'
import { type SamlMetadataEndpoint, samlMetadataEndpoint } from './metadata-endpoint'
import { type SamlPostEndpoint, samlPostEndpoint } from './post-endpoint'
import { samlSchema } from './schema'
import { followSessions, linkAfterChallenge } from './session-link'
import { resolveSaml } from './settings'
import { type SignInSamlEndpoint, signInSamlEndpoint } from './sign-in-endpoint'
import type { SamlOptions } from './types'

/** The SAML routes. */
export type SamlEndpoints = SamlConnectionEndpoints &
  SamlLogoutEndpoints & {
    readonly signInSaml: SignInSamlEndpoint
    readonly samlAcs: SamlAcsEndpoint
    readonly samlComplete: SamlCompleteEndpoint
    readonly samlMetadata: SamlMetadataEndpoint
    readonly samlPost: SamlPostEndpoint
  }

function requirePlugin(ids: readonly string[], id: string, why: string): void {
  if (!ids.includes(id))
    throw new AuthwardError('INVALID_OPTIONS', { message: `saml: add the ${id} plugin, ${why}` })
}

/**
 * Enterprise single sign-on with SAML 2.0, for identity providers such as Okta, Microsoft
 * Entra ID and Google Workspace. Assertions must be signed with SHA-256 or stronger, each is
 * accepted once, and an answer to a sign-in request is only accepted in the browser that
 * made it. Users on the organization's verified domains are created at first sign-in and
 * join with a role mapped from their groups. Needs the `organization` and `sso` plugins
 * (domains are verified once, for both). The setup routes are server only.
 * @example
 * saml({ assignableRoles: ['member', 'admin'] })
 */
export function saml(options: SamlOptions = {}): AuthPlugin<SamlEndpoints> {
  const settings = resolveSaml(options)
  return {
    id: 'saml',
    schema: samlSchema,
    $ERROR_CODES: SAML_ERROR_CODES,
    endpoints: {
      ...samlConnectionEndpoints(settings),
      signInSaml: signInSamlEndpoint(settings),
      samlAcs: samlAcsEndpoint(settings),
      samlComplete: samlCompleteEndpoint(settings),
      samlMetadata: samlMetadataEndpoint(settings),
      samlPost: samlPostEndpoint(settings),
      ...samlLogoutEndpoints(settings),
    },
    signIn: linkAfterChallenge,
    onEvent: followSessions,
    init: (context) => {
      const ids = context.resolved.plugins.map((plugin) => plugin.id)
      requirePlugin(ids, 'organization', 'which SAML connections belong to')
      requirePlugin(ids, 'sso', 'which verifies the domains SAML signs in for')
      requireOrganizationRole(context, 'saml', settings.defaultRole)
    },
    rateLimit: [
      // A whole office can share one address. Answers are signed and work once, so these
      // limits only keep out floods.
      { path: '/sign-in/saml', window: 60, max: 120 },
      { path: '/saml/post/*', window: 60, max: 120 },
      { path: '/saml/acs/*', window: 60, max: 300 },
      { path: '/saml/complete/*', window: 60, max: 300 },
      { path: '/saml/slo/*', window: 60, max: 300 },
    ],
  }
}
