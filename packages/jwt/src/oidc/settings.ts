import { AuthwardError } from '@authward/core'
import { parseUrl, resourceMap } from '../resources'
import { DEFAULT_ID_TOKEN_LIFETIME } from '../settings'
import type { OidcProviderOptions, ResolvedOidc } from './types'

const MINUTE = 60
const DAY = 86_400
/** The scopes every provider knows. */
export const STANDARD_SCOPES: readonly string[] = ['openid', 'profile', 'email', 'offline_access']
const SCOPE_NAME = /^[A-Za-z0-9:._-]{1,64}$/
const HOST_NAME = /^[a-z0-9.-]{1,253}$/
const SCHEME = /^[a-z][a-z0-9+-]{1,31}$/
/** Schemes a browser gives a meaning of its own, so they never belong to an app. */
const BROWSER_SCHEMES =
  /^(https?|wss?|ftp|file|data|blob|javascript|vbscript|about|view-source|filesystem|mailto|tel)$/
const DEFAULT_OPEN_SCOPES = ['openid', 'profile', 'email']

function fail(message: string): never {
  throw new AuthwardError('INTERNAL_ERROR', { message: `oidcProvider: ${message}` })
}

function whole(value: number, min: number, max: number, label: string): number {
  if (!Number.isInteger(value) || value < min || value > max)
    fail(`${label} must be a whole number from ${min} to ${max}.`)
  return value
}

/** A page link: a path on this site, or an https URL (http only on localhost). */
function checkPage(value: string, label: string): string {
  if (value.startsWith('/') && !value.startsWith('//') && !value.includes('\\')) return value
  const url = parseUrl(value)
  const local = url?.hostname === 'localhost' || url?.hostname === '127.0.0.1'
  if (url && (url.protocol === 'https:' || (url.protocol === 'http:' && local))) return value
  return fail(`${label} must be a path such as "/consent" or an https URL.`)
}

function scopeSet(extra: readonly string[]): Set<string> {
  for (const scope of extra)
    if (!SCOPE_NAME.test(scope)) fail(`the scope "${scope}" may only use A-Z, 0-9 and :._-`)
  return new Set([...STANDARD_SCOPES, ...extra])
}

function openScopes(
  options: { readonly scopes?: readonly string[] } | undefined,
  scopes: ReadonlySet<string>,
  label: string,
): ReadonlySet<string> | null {
  if (!options) return null
  const list = options.scopes ?? DEFAULT_OPEN_SCOPES
  for (const scope of list)
    if (!scopes.has(scope)) fail(`${label}.scopes has the unknown scope "${scope}".`)
  return new Set(list)
}

function hostList(hosts: readonly string[], label: string): string[] {
  const lower = hosts.map((host) => host.toLowerCase())
  if (lower.some((host) => !HOST_NAME.test(host))) fail(`${label} must be host names.`)
  return lower
}

function schemeSet(schemes: readonly string[]): ReadonlySet<string> {
  for (const scheme of schemes)
    if (!SCHEME.test(scheme) || BROWSER_SCHEMES.test(scheme))
      fail(`appSchemes has "${scheme}", which is not the scheme of an app.`)
  return new Set(schemes)
}

/** Fills in defaults and refuses unsafe options at start-up. */
export function resolveOidc(options: OidcProviderOptions, jwtExpiresIn: number): ResolvedOidc {
  const scopes = scopeSet(options.scopes ?? [])
  const hosts = options.clientIdMetadata?.allowedHosts
  return {
    loginPage: checkPage(options.loginPage, 'loginPage'),
    consentPage: checkPage(options.consentPage, 'consentPage'),
    logoutPage:
      options.logoutPage === undefined ? null : checkPage(options.logoutPage, 'logoutPage'),
    scopes,
    accessTokenExpiresIn: whole(
      options.accessTokenExpiresIn ?? jwtExpiresIn,
      30,
      jwtExpiresIn,
      'accessTokenExpiresIn',
    ),
    idTokenExpiresIn: whole(
      options.idTokenExpiresIn ?? DEFAULT_ID_TOKEN_LIFETIME,
      60,
      DAY,
      'idTokenExpiresIn',
    ),
    refreshTokenExpiresIn: whole(
      options.refreshTokenExpiresIn ?? 30 * DAY,
      60 * MINUTE,
      365 * DAY,
      'refreshTokenExpiresIn',
    ),
    registrationScopes: openScopes(options.dynamicRegistration, scopes, 'dynamicRegistration'),
    allowRegistration: options.dynamicRegistration?.allow,
    documentScopes: openScopes(options.clientIdMetadata, scopes, 'clientIdMetadata'),
    documentHosts: hosts ? hostList(hosts, 'clientIdMetadata.allowedHosts') : null,
    maximumClients: whole(options.maximumClients ?? 100, 1, 10_000, 'maximumClients'),
    resources: resourceMap(options.resources ?? [], fail),
    appSchemes: schemeSet(options.appSchemes ?? []),
    authorize: options.authorize,
    getIdTokenClaims: options.getIdTokenClaims,
    getUserinfoClaims: options.getUserinfoClaims,
    getAccessTokenClaims: options.getAccessTokenClaims,
    claimsSupported: options.claimsSupported ?? [],
    internalHosts: new Set(hostList(options.internalHosts ?? [], 'internalHosts')),
    resolveHost: options.resolveHost,
  }
}
