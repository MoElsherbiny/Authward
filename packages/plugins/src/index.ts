/**
 * @authward/plugins: the official plugins. Two-factor sign-in with step-up checks,
 * user administration with impersonation, API keys, passwordless sign-in (magic links, email and phone codes, anonymous users), captcha,
 * breached password checks, trusted devices, risk-based sign-in checks, an append-only
 * audit log, generic OAuth providers and organizations with teams, roles and permissions,
 * all built on the public plugin API that third-party plugins use too.
 * @packageDocumentation
 */

export {
  type AccessControl,
  createAccessControl,
  type Grants,
  hasPermission,
  type PermissionRequest,
  parseRoles,
  type Role,
  type Statements,
} from './access/access'
export {
  adminRole,
  type DefaultStatements,
  defaultAccessControl,
  defaultRoles,
  defaultStatements,
  memberRole,
  ownerRole,
} from './access/defaults'
export * from './admin/index'
export * from './anonymous/index'
export * from './api-key/index'
export * from './audit-log'
export * from './captcha/index'
export * from './device-authorization/index'
export * from './email-otp/index'
export * from './generic-oauth/index'
export * from './have-i-been-pwned/index'
export * from './last-login-method/index'
export * from './magic-link/index'
export * from './multi-session/index'
export * from './one-time-token/index'
export * from './open-api/index'
export * from './organization/index'
export * from './phone-number/index'
export * from './privacy'
export * from './risk-checks/index'
export * from './scim/index'
export { PLUGIN_ERROR_CODES, type PluginErrorCode } from './shared/errors'
export {
  consoleSms,
  type MessageBirdOptions,
  messageBirdSms,
  type SmsMessage,
  type SmsSender,
  type TwilioOptions,
  twilioSms,
  type VonageOptions,
  vonageSms,
} from './shared/sms'
export * from './sso/index'
export * from './sso-setup'
export * from './trusted-devices/index'
export * from './two-factor/index'
export * from './username/index'
export * from './webhooks'
