import { type AuthPlugin, AuthwardError, type EndpointContext } from '@authward/core'
import { registerOrganizationGuard, requireKnownRole } from '../organization/registry'
import { type SsoCallbackEndpoint, ssoCallbackEndpoint } from './callback-endpoint'
import { type SsoConnectionEndpoints, ssoConnectionEndpoints } from './connection-endpoints'
import { type SsoDomainEndpoints, ssoDomainEndpoints } from './domain-endpoints'
import { createSsoGate, followSessions, ssoOrganizationGuard, ssoSignUpGuard } from './enforcement'
import { SSO_ERROR_CODES } from './errors'
import { DiscoveryCache, SECRET_COLUMN } from './provider'
import { ssoSchema } from './schema'
import { type ResolvedSso, resolveSso } from './settings'
import { type SignInSsoEndpoint, signInSsoEndpoint } from './sign-in-endpoint'
import type { SsoOptions } from './types'

/** The SSO routes. */
export type SsoEndpoints = SsoDomainEndpoints &
  SsoConnectionEndpoints & {
    readonly signInSso: SignInSsoEndpoint
    readonly ssoCallback: SsoCallbackEndpoint
  }

/** Runtime settings and cache registered per SSO plugin instance for sibling plugins. */
export interface SsoRuntime {
  readonly settings: ResolvedSso
  readonly cache: DiscoveryCache
}

const ssoRuntimeByPlugin = new WeakMap<AuthPlugin, SsoRuntime>()

/** Returns the installed SSO plugin's settings and discovery cache, or `null`. */
export function ssoRuntimeOf(ctx: Pick<EndpointContext, 'context'>): SsoRuntime | null {
  const plugin = ctx.context.resolved.plugins.find((item) => item.id === 'sso')
  return (plugin ? ssoRuntimeByPlugin.get(plugin) : undefined) ?? null
}

/**
 * Enterprise single sign-on with OpenID Connect. An organization proves it owns a domain
 * with a DNS TXT record, then connects its identity provider (Okta, Microsoft Entra ID,
 * Google Workspace, Auth0, Keycloak and others). Users on that domain sign in through it,
 * are created at first sign-in, and join the organization with a role mapped from their
 * groups. Needs the `organization` plugin. The setup routes are server only.
 * @example
 * sso({ assignableRoles: ['member', 'admin'], membershipLimit: 500 })
 */
export function sso(options: SsoOptions = {}): AuthPlugin<SsoEndpoints> {
  const settings = resolveSso(options)
  const cache = new DiscoveryCache(settings.resolveHost)
  const plugin: AuthPlugin<SsoEndpoints> = {
    id: 'sso',
    schema: ssoSchema,
    sealed: [SECRET_COLUMN],
    $ERROR_CODES: SSO_ERROR_CODES,
    endpoints: {
      ...ssoDomainEndpoints(settings),
      ...ssoConnectionEndpoints(settings, cache),
      signInSso: signInSsoEndpoint(settings, cache),
      ssoCallback: ssoCallbackEndpoint(settings, cache),
    },
    signIn: createSsoGate(settings),
    hooks: { before: [ssoSignUpGuard] },
    onEvent: followSessions,
    init: (context) => {
      if (!context.resolved.plugins.some((item) => item.id === 'organization'))
        throw new AuthwardError('INVALID_OPTIONS', {
          message: 'sso: add the organization plugin, which SSO connections belong to',
        })
      requireKnownRole(context, 'sso', settings.defaultRole)
      registerOrganizationGuard(context, ssoOrganizationGuard)
    },
    rateLimit: [
      // A whole office can share one address, and callbacks are tied to a single-use state.
      { path: '/sign-in/sso', window: 60, max: 120 },
      { path: '/sso/callback/*', window: 60, max: 300 },
    ],
  }
  ssoRuntimeByPlugin.set(plugin, { settings, cache })
  return plugin
}
