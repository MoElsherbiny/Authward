/**
 * SAML 2.0 single sign-on for Authward.
 * @module
 */

export type { SamlAcsEndpoint } from './acs-endpoint'
export { certificateExpiry, normalizeCertificate } from './certificates'
export type { SamlCompleteEndpoint } from './complete-endpoint'
export type { SamlConnectionEndpoints, SamlConnectionView } from './connection-endpoints'
export { SAML_ERROR_CODES, type SamlErrorCode } from './errors'
export type { SamlLogoutEndpoints } from './logout-endpoints'
export { type ParsedMetadata, parseIdpMetadata } from './metadata'
export type { SamlMetadataEndpoint } from './metadata-endpoint'
export { type SamlEndpoints, saml } from './plugin'
export type { SamlPostEndpoint } from './post-endpoint'
export { samlSchema } from './schema'
export type { SamlRedirect, SignInSamlEndpoint } from './sign-in-endpoint'
export type { SamlAttributeMapping, SamlConnection, SamlOptions, SamlSigningKey } from './types'
