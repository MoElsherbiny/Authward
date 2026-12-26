import { type AuthPlugin, AuthwardError } from '@authward/core'
import { scimGate } from './access'
import { SCIM_ERROR_CODES } from './errors'

import { type ScimGroupEndpoints, scimGroupEndpoints } from './group-endpoints'
import { type ScimMetaEndpoints, scimMetaEndpoints } from './meta-endpoints'
import { scimSchema } from './schema'
import { checkScimRoles, resolveScim } from './settings'
import {
  registerScimSettings,
  type ScimTokenEndpoints,
  scimTokenEndpoints,
} from './token-endpoints'
import type { ScimOptions } from './types'
import { type ScimUserEndpoints, scimUserEndpoints } from './user-endpoints'

/** The SCIM routes. */
export type ScimEndpoints = ScimTokenEndpoints &
  ScimUserEndpoints &
  ScimGroupEndpoints &
  ScimMetaEndpoints

/**
 * SCIM 2.0 directory sync. An organization's identity provider (Okta, Microsoft Entra ID
 * and others) creates, updates, deactivates and deletes its users through
 * `/scim/v2/Users`, with a bearer token made for that organization. A deactivated user's
 * sessions end at once and every sign-in is refused. The directory only manages emails on
 * domains its organization verified, so it can't touch anyone else's account. Directory
 * groups can set organization roles with `groupRoles`. Needs the
 * `organization` and `sso` plugins.
 * @example
 * scim({ defaultRole: 'member', membershipLimit: 500 })
 */
export function scim(options: ScimOptions = {}): AuthPlugin<ScimEndpoints> {
  const settings = resolveScim(options)
  const plugin: AuthPlugin<ScimEndpoints> = {
    id: 'scim',
    schema: scimSchema,
    $ERROR_CODES: SCIM_ERROR_CODES,
    endpoints: {
      ...scimTokenEndpoints(settings),
      ...scimUserEndpoints(settings),
      ...scimGroupEndpoints(settings),
      ...scimMetaEndpoints(),
    },
    signIn: scimGate,
    init: (context) => {
      const ids = new Set(context.resolved.plugins.map((plugin) => plugin.id))
      if (!ids.has('organization') || !ids.has('sso'))
        throw new AuthwardError('INVALID_OPTIONS', {
          message:
            'scim: add the organization and sso plugins. Users are checked against verified domains.',
        })
      checkScimRoles(context, settings)
    },
    rateLimit: [{ path: '/scim/v2/*', window: 60, max: 600 }],
  }
  registerScimSettings(plugin, settings)
  return plugin
}
