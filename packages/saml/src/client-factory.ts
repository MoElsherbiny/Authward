import { authUrl, type EndpointContext } from '@authward/core'
import { SAML, type SamlConfig, ValidateInResponseTo } from '@node-saml/node-saml'
import { REQUEST_TTL_MS, StoreCacheProvider } from './cache'
import type { ResolvedSaml } from './settings'
import type { SamlConnection } from './types'

/** Where the identity provider posts its response for a connection. */
export const acsPath = (providerId: string): string => `/saml/acs/${encodeURIComponent(providerId)}`

/** Where this app's metadata for a connection is served. */
export const metadataPath = (providerId: string): string =>
  `/saml/metadata/${encodeURIComponent(providerId)}`

/** Where the response is finished in the browser that started the sign-in. */
export const completePath = (providerId: string): string =>
  `/saml/complete/${encodeURIComponent(providerId)}`

/** Where the identity provider sends logout requests and answers for a connection. */
export const sloPath = (providerId: string): string => `/saml/slo/${encodeURIComponent(providerId)}`

/** Where a sign-in request is posted from, for identity providers that take only forms. */
export const postPath = (providerId: string): string =>
  `/saml/post/${encodeURIComponent(providerId)}`

/** Where the browser returns once the identity provider signed the user out. */
export const logoutDonePath = '/saml/logout/done'

/** This app's entity id: the one the admin set, or the metadata URL. */
export function spEntityIdOf(ctx: EndpointContext, row: SamlConnection): string {
  return row.spEntityId ?? authUrl(ctx, metadataPath(row.providerId))
}

/** The SAML settings shared by sign-in, the response check and the metadata. */
export interface ClientInput {
  readonly ctx: EndpointContext
  readonly settings: ResolvedSaml
  readonly row: SamlConnection
  /** Makes the request with this id, chosen earlier, in place of a new one. */
  readonly requestId?: string
}

/** A new id for a request: an underscore and 20 random bytes as hex. */
export function newRequestId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(20))
  return `_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
}

/** What every client of a connection needs, and the key that signs, when it should. */
function baseOptions(input: ClientInput, sign: boolean): SamlConfig {
  const { ctx, settings, row } = input
  const [key] = settings.signingKeys
  const entityId = spEntityIdOf(ctx, row)
  return {
    callbackUrl: authUrl(ctx, acsPath(row.providerId)),
    logoutCallbackUrl: authUrl(ctx, sloPath(row.providerId)),
    issuer: entityId,
    audience: entityId,
    idpIssuer: row.idpEntityId,
    idpCert: [...row.idpCertificates],
    cacheProvider: new StoreCacheProvider(ctx.context, row.id),
    requestIdExpirationPeriodMs: REQUEST_TTL_MS,
    acceptedClockSkewMs: settings.clockSkewMs,
    signatureAlgorithm: 'sha256',
    digestAlgorithm: 'sha256',
    generateUniqueId: () => input.requestId ?? newRequestId(),
    ...(sign && key ? { privateKey: key.privateKey, publicCert: key.certificate } : {}),
  }
}

/**
 * Builds the library client for one connection, with the strict settings: the assertion
 * must be signed by one of the connection's certificates, carry this app as its audience
 * and the identity provider as its issuer, answer a request this app made (unless the
 * connection allows IdP-initiated sign-in) and never have been seen before.
 */
export function buildSaml(input: ClientInput): SAML {
  const { settings, row } = input
  return new SAML({
    ...baseOptions(input, row.signRequests),
    entryPoint: row.idpSsoUrl,
    identifierFormat: row.nameIdFormat,
    // A form carries the request as it is. Only a request in a URL is compressed.
    skipRequestCompression: row.idpSsoBinding === 'post',
    wantAssertionsSigned: true,
    wantAuthnResponseSigned: row.wantResponseSigned,
    validateInResponseTo: row.allowIdpInitiated
      ? ValidateInResponseTo.ifPresent
      : ValidateInResponseTo.always,
    rejectReplayedAssertions: true,
    maxAssertionAgeMs: settings.maxAssertionAgeMs,
    disableRequestedAuthnContext: true,
  })
}

/** Builds the client for single logout. Its messages are always signed when there is a key. */
export function buildLogoutSaml(input: ClientInput): SAML {
  const url = input.row.idpSloUrl ?? input.row.idpSsoUrl
  return new SAML({
    ...baseOptions(input, true),
    entryPoint: url,
    logoutUrl: url,
    wantAuthnResponseSigned: true,
    validateInResponseTo: ValidateInResponseTo.always,
    rejectReplayedAssertions: true,
  })
}
