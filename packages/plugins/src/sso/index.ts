/**
 * Enterprise single sign-on (OpenID Connect).
 * @packageDocumentation
 */

export type { SsoCallbackEndpoint } from './callback-endpoint'
export type { SsoConnectionEndpoints } from './connection-endpoints'
export type { SsoDomainClaim, SsoDomainEndpoints } from './domain-endpoints'
export { SSO_ERROR_CODES, type SsoErrorCode } from './errors'
export {
  groupsOf as ssoGroupsOf,
  type MappedConnection,
  syncMembership as syncSsoMembership,
} from './membership'
export { type SsoEndpoints, sso } from './plugin'
export type { SsoDomainCheck } from './recheck'
export { emailDomain as ssoEmailDomain } from './resolve'
export { type RoleMappingInput, type RoleRule, roleRules as ssoRoleRules } from './role-rules'
export { organizationExists, verifiedOwner as verifiedSsoDomain } from './rows'
export type {
  ConnectionIdBody,
  CreateConnectionBody,
  DomainBody,
  OrganizationQuery,
  RecheckDomainsBody,
  SignInSsoBody,
  SsoCallbackQuery,
  UpdateConnectionBody,
} from './schemas'
export { roleMapping as ssoRoleMappingSchema } from './schemas'
export { type ResolvedSso, resolveSso } from './settings'
export type { SignInSsoEndpoint, SsoRedirect } from './sign-in-endpoint'
export type { SsoConnection, SsoDnsRecord, SsoDomain, SsoOptions } from './types'
