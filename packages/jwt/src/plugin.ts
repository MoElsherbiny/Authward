import {
  type AuthContext,
  type AuthPlugin,
  AuthwardError,
  type ModelDefinition,
  type PluginRateLimit,
} from '@authward/core'
import { type ClientManageEndpoints, clientManageEndpoints } from './clients/manage-endpoints'
import { clientSchema } from './clients/schema'
import { resolveClientCredentials } from './clients/settings'
import { type ClientTokenEndpoint, clientTokenEndpoint } from './clients/token-endpoint'
import { type JwtEndpoints, jwtEndpoints } from './endpoints'
import { KEY_COLUMN } from './keys'
import {
  OIDC_RATE_LIMITS,
  type OidcProviderEndpoints,
  oidcProviderEndpoints,
} from './oidc/endpoints'
import { followSessions } from './oidc/lifecycle'
import type { Provider } from './oidc/provider'
import { AUTHORIZATIONS, CONSENTS, GRANTS, oidcSchema } from './oidc/schema'
import { resolveOidc } from './oidc/settings'
import { signInRecorder } from './oidc/sign-ins'
import { findResource } from './resources'
import { jwtSchema } from './schema'
import { issuerOf, resolveJwt } from './settings'
import type { JwtOptions } from './types'

/** The routes of client credentials, added when `clientCredentials` is set. */
export type ClientCredentialsEndpoints = ClientManageEndpoints & {
  readonly oauth2Token: ClientTokenEndpoint
}

type WithClients<O> = O extends { readonly clientCredentials: object }
  ? ClientCredentialsEndpoints
  : unknown
type WithProvider<O> = O extends { readonly oidcProvider: object } ? OidcProviderEndpoints : unknown

/** The `jwt` routes, with client credentials and provider routes when the options turn them on. */
export type JwtPluginEndpoints<O extends JwtOptions> = JwtEndpoints &
  WithClients<O> &
  WithProvider<O>

type Schema = Record<string, Partial<ModelDefinition>>

/** Without its trailing slashes. A loop, as `/\/+$/` takes quadratic time on long runs. */
function normalizeResource(value: string): string {
  let end = value.length
  while (value[end - 1] === '/') end--
  return value.slice(0, end)
}

function checkAudienceResources(
  audience: string | readonly string[] | undefined,
  resources: ReadonlyMap<string, string>,
): void {
  if (audience === undefined || resources.size === 0) return
  const normalized = new Set([...resources.values()].map(normalizeResource))
  for (const value of typeof audience === 'string' ? [audience] : audience)
    if (findResource(resources, value) !== null || normalized.has(normalizeResource(value)))
      throw new AuthwardError('INTERNAL_ERROR', {
        message: 'jwt: audience must not overlap with configured resources.',
      })
}

/**
 * Short-lived JWTs for the signed-in user, and a public JWKS so other services can
 * check them without calling the auth server. Keys are made, sealed with the app
 * secret and rotated for you. `GET /token` returns a token; `GET /jwks` lists the keys.
 * With `clientCredentials`, machine clients get tokens from `POST /oauth2/token`.
 * With `oidcProvider`, other apps can sign their users in with this app (OpenID Connect).
 * @example
 * jwt({ audience: 'https://api.example.com' })
 */
export function jwt<const O extends JwtOptions = JwtOptions>(
  options: O = {} as O,
): AuthPlugin<JwtPluginEndpoints<O>> {
  const settings = resolveJwt(options)
  let endpoints: Record<string, unknown> = { ...jwtEndpoints(settings) }
  let schema: Schema = { ...jwtSchema }
  const rateLimit: PluginRateLimit[] = [{ path: '/token', window: 60, max: 60 }]
  const clients = options.clientCredentials
    ? resolveClientCredentials(options.clientCredentials, settings.expiresIn)
    : null
  let provider: Provider | null = null
  if (clients) {
    checkAudienceResources(settings.audience, clients.resources)
    endpoints = {
      ...endpoints,
      ...clientManageEndpoints(clients),
      oauth2Token: clientTokenEndpoint(settings, clients),
    }
    schema = { ...schema, ...clientSchema }
    // High, as a whole fleet of workers may share one address and its secrets can't be guessed.
    rateLimit.push({ path: '/oauth2/token', window: 60, max: 600 })
  }
  if (options.oidcProvider) {
    const oidc = resolveOidc(options.oidcProvider, settings.expiresIn)
    checkAudienceResources(settings.audience, oidc.resources)
    provider = { jwt: settings, settings: oidc, machines: clients }
    endpoints = { ...endpoints, ...oidcProviderEndpoints(provider) }
    schema = { ...schema, ...oidcSchema }
    rateLimit.push(...OIDC_RATE_LIMITS)
  }
  // The endpoint type follows the options through conditional types, which TypeScript
  // can't narrow inside the function, so the built record is cast to it once.
  return {
    id: 'jwt',
    init: (context: Pick<AuthContext, 'baseURL' | 'basePath'>) => {
      issuerOf(settings, context)
    },
    schema,
    sealed: [KEY_COLUMN],
    ...(provider
      ? {
          credentials: { models: [GRANTS, CONSENTS, AUTHORIZATIONS] },
          onEvent: followSessions(provider),
          signIn: signInRecorder,
          $ERROR_CODES: { CLIENT_METADATA_UNAVAILABLE: 503 },
        }
      : {}),
    endpoints: endpoints as unknown as JwtPluginEndpoints<O>,
    rateLimit,
  }
}
