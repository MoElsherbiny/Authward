/**
 * Directory sync (SCIM 2.0).
 * @packageDocumentation
 */

export { SCIM_ERROR_CODES, type ScimErrorCode } from './errors'
export type { ScimGroupEndpoints } from './group-endpoints'
export type { ScimMetaEndpoints } from './meta-endpoints'
export { type ScimEndpoints, scim } from './plugin'
export type {
  CreatedScimToken,
  CreateScimTokenBody,
  ScimOrganizationQuery,
  ScimTokenEndpoints,
  ScimTokenIdBody,
} from './token-endpoints'
export type { ScimOptions, ScimToken } from './types'
export type { ScimUserEndpoints } from './user-endpoints'
