import { type AuthPlugin, AuthwardError } from '@authward/core'
import { type SsoSetupAdminEndpoints, ssoSetupAdminEndpoints } from './admin-endpoints'
import { SSO_SETUP_ERROR_CODES } from './errors'
import { type SsoSetupPortalEndpoints, ssoSetupPortalEndpoints } from './portal-endpoints'
import { ssoSetupSchema } from './schema'
import { resolveSsoSetup } from './settings'
import type { SsoSetupOptions } from './types'

/** The SSO setup routes. */
export type SsoSetupEndpoints = SsoSetupAdminEndpoints & SsoSetupPortalEndpoints

/**
 * A self-service setup portal. An organization admin makes a link and sends it to their IT
 * team, who verify the email domain, connect the identity provider and make a SCIM token on
 * your setup page, with no account in your app. Nothing they make works until an admin
 * approves the link: connections stay off and SCIM tokens stay expired. A link belongs to one
 * organization, expires, can be stopped, and stops when its admin loses the admin role.
 * Needs the `organization` and `sso` plugins; SCIM tokens also need `scim`.
 * @example
 * ssoSetup({ portalURL: 'https://your-app.com/sso-setup', issuerHosts: ['okta.com'] })
 */
export function ssoSetup(options: SsoSetupOptions = {}): AuthPlugin<SsoSetupEndpoints> {
  const settings = resolveSsoSetup(options)
  return {
    id: 'sso-setup',
    schema: ssoSetupSchema,
    $ERROR_CODES: SSO_SETUP_ERROR_CODES,
    endpoints: { ...ssoSetupAdminEndpoints(settings), ...ssoSetupPortalEndpoints(settings) },
    init: (context) => {
      const ids = new Set(context.resolved.plugins.map((plugin) => plugin.id))
      if (!ids.has('organization') || !ids.has('sso'))
        throw new AuthwardError('INVALID_OPTIONS', {
          message: 'ssoSetup: add the organization and sso plugins.',
        })
    },
    rateLimit: [
      { path: '/sso-setup/links', window: 60, max: 10 },
      { path: '/sso-setup/links/*', window: 60, max: 10 },
      { path: '/sso-setup/portal', window: 60, max: 60 },
      { path: '/sso-setup/portal/*', window: 60, max: 60 },
    ],
  }
}
