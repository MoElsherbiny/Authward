import type { OAuthProvider } from '../oauth/types'
import type { AuthPlugin } from '../plugins/types'
import { fail } from './fail'
import { readOriginPattern } from './origin-pattern'
import { checkSecret } from './secret'
import type { OAuthProxyOptions, ResolvedOAuthProxy, ResolvedSocialSettings } from './social-types'
import type { AuthOptions } from './types'
import { resolveOrigin } from './validate-urls'

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/

function checkProvider(provider: OAuthProvider, where: string): void {
  if (typeof provider !== 'object' || provider === null) fail(where, 'pass a provider object.')
  if (typeof provider.id !== 'string' || !ID_PATTERN.test(provider.id))
    fail(`${where}.id`, 'use lower-case letters, digits and "-", such as "github".')
  if (provider.id === 'credential') fail(`${where}.id`, '"credential" is kept for passwords.')
  if (typeof provider.clientId !== 'string' || provider.clientId.trim() === '')
    fail(`${where}.clientId`, `set the client id for ${provider.id}.`)
  if (provider.pkce === false && !provider.clientSecret && !provider.getClientSecret)
    fail(`${where}.pkce`, 'without a client secret, PKCE must stay on.')
  if (typeof provider.getProfile !== 'function')
    fail(`${where}.getProfile`, 'pass a function that returns the profile.')
}

function resolveOAuthProxy(proxy: OAuthProxyOptions | undefined): ResolvedOAuthProxy | undefined {
  if (proxy === undefined) return undefined
  const origins = proxy.previewOrigins
  if (!Array.isArray(origins)) fail('oauthProxy.previewOrigins', 'pass an array of origins.')
  return {
    productionOrigin: resolveOrigin('oauthProxy.productionURL', proxy.productionURL),
    secret: checkSecret('oauthProxy.secret', proxy.secret),
    previewOrigins: origins.map((value: string, index) => {
      // A shared host is fine here: a preview must also seal its state with the shared secret.
      const read = readOriginPattern(value, { allowSharedHosts: true })
      if ('origin' in read) return read.origin
      return fail(`oauthProxy.previewOrigins[${index}]`, `"${value}" ${read.problem}`)
    }),
  }
}

/**
 * Checks the providers from the options and from plugins, and fills in linking defaults.
 * @throws AuthwardError INVALID_OPTIONS for a bad or repeated provider
 */
export function resolveSocialSettings(
  options: AuthOptions,
  plugins: readonly AuthPlugin[],
): ResolvedSocialSettings {
  const providers = new Map<string, OAuthProvider>()
  const all = [
    ...(options.socialProviders ?? []).map((p, i) => ({ p, where: `socialProviders[${i}]` })),
    ...plugins.flatMap((plugin) =>
      (plugin.socialProviders ?? []).map((p) => ({ p, where: `plugins.${plugin.id}` })),
    ),
  ]
  for (const { p, where } of all) {
    checkProvider(p, where)
    if (providers.has(p.id)) fail(where, `the provider id "${p.id}" is used twice.`)
    providers.set(p.id, p)
  }
  const linking = options.accountLinking ?? {}
  const fetcher = options.advanced?.fetch ?? ((input, init) => globalThis.fetch(input, init))
  if (typeof fetcher !== 'function') fail('advanced.fetch', 'pass a fetch function.')
  return {
    socialProviders: providers,
    accountLinking: {
      enabled: linking.enabled ?? true,
      trustedProviders: [...(linking.trustedProviders ?? [])],
      allowDifferentEmails: linking.allowDifferentEmails ?? false,
    },
    oauthProxy: resolveOAuthProxy(options.oauthProxy),
    fetch: fetcher,
  }
}
