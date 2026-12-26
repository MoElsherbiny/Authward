import { AuthwardError } from '../domain/errors'
import { type FetchFn, fetchJson } from './http'
import type { ProviderEndpoints } from './types'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/** Only HTTPS, except on this machine for local development and tests. */
function checkUrl(value: unknown, field: string): string {
  if (typeof value !== 'string') throw invalid(`${field} is missing.`)
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw invalid(`${field} is not a URL.`)
  }
  const local = url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname)
  if (url.protocol !== 'https:' && !local) throw invalid(`${field} must use https.`)
  return url.toString()
}

const invalid = (message: string): AuthwardError =>
  new AuthwardError('PROVIDER_ERROR', { message: `Discovery document: ${message}` })

const optional = (value: unknown, field: string): string | undefined =>
  value === undefined ? undefined : checkUrl(value, field)

/**
 * Reads an OpenID Connect discovery document and returns the provider's endpoints.
 * The document's `issuer` must equal the issuer it was fetched for, as the spec asks.
 * @param issuerOrUrl the issuer, such as `https://accounts.example.com`, or the full
 * `/.well-known/openid-configuration` URL
 * @throws AuthwardError PROVIDER_ERROR
 */
export async function discoverEndpoints(
  fetcher: FetchFn,
  issuerOrUrl: string,
): Promise<ProviderEndpoints> {
  const base = checkUrl(issuerOrUrl, 'discoveryUrl')
  const url = base.includes('/.well-known/')
    ? base
    : `${base.replace(/\/$/, '')}/.well-known/openid-configuration`
  const doc = await fetchJson(fetcher, url, {}, 'PROVIDER_ERROR')
  const issuer = checkUrl(doc.issuer, 'issuer')
  const expected = url.slice(0, url.indexOf('/.well-known/'))
  if (issuer.replace(/\/$/, '') !== expected.replace(/\/$/, ''))
    throw invalid('issuer does not match the discovery URL.')
  const endpoints: ProviderEndpoints = {
    authorization: checkUrl(doc.authorization_endpoint, 'authorization_endpoint'),
    token: checkUrl(doc.token_endpoint, 'token_endpoint'),
    issuer: doc.issuer as string,
  }
  const userInfo = optional(doc.userinfo_endpoint, 'userinfo_endpoint')
  const jwks = optional(doc.jwks_uri, 'jwks_uri')
  const methods = doc.token_endpoint_auth_methods_supported
  const revocation = optional(doc.revocation_endpoint, 'revocation_endpoint')
  return {
    ...endpoints,
    ...(userInfo ? { userInfo } : {}),
    ...(jwks ? { jwks } : {}),
    ...(Array.isArray(methods)
      ? { tokenAuthMethods: methods.filter((one): one is string => typeof one === 'string') }
      : {}),
    ...(revocation ? { revocation } : {}),
  }
}
