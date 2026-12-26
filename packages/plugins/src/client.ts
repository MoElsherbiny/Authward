/**
 * Client plugins for `createAuthClient({ plugins: [...] })`. Typed methods already come from
 * the server plugins; these only tell the client the HTTP method of routes it can't guess
 * and which routes start a session.
 * @module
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

/** The shape `@authward/client` accepts as a plugin. */
export interface AuthwardClientPlugin {
  readonly id: string
  readonly pathMethods?: Readonly<Record<string, 'GET' | 'POST'>>
  readonly sessionRoutes?: readonly string[]
}

/** For `admin`: acting as a user, and stopping, change who is signed in. */
export function adminClient(): AuthwardClientPlugin {
  return {
    id: 'admin',
    pathMethods: { '/admin/stop-impersonating': 'POST' },
    sessionRoutes: ['/admin/impersonate-user', '/admin/stop-impersonating'],
  }
}

/**
 * For `twoFactor`: `sendOtp` and `sendSms` post with no body, `verify` starts a session, and
 * turning the second factor on or off changes the user.
 */
export function twoFactorClient(): AuthwardClientPlugin {
  return {
    id: 'two-factor',
    pathMethods: { '/two-factor/send-otp': 'POST', '/two-factor/send-sms': 'POST' },
    sessionRoutes: ['/two-factor/verify', '/two-factor/confirm', '/two-factor/disable'],
  }
}

/** For `trustedDevices`: `list` reads and `revokeAll` posts with no body. */
export function trustedDevicesClient(): AuthwardClientPlugin {
  return {
    id: 'trusted-devices',
    pathMethods: { '/trusted-devices/list': 'GET', '/trusted-devices/revoke-all': 'POST' },
  }
}

/** For `ssoSetup`: `portal.finish` posts with no body. */
export function ssoSetupClient(): AuthwardClientPlugin {
  return { id: 'sso-setup', pathMethods: { '/sso-setup/portal/finish': 'POST' } }
}

/** For `auditLog`: `list` reads the signed-in user's history. */
export function auditLogClient(): AuthwardClientPlugin {
  return { id: 'audit-log', pathMethods: { '/audit-log/list': 'GET' } }
}

/** For `privacy`: `exportMyData` and `listConsents` are reads. */
export function privacyClient(): AuthwardClientPlugin {
  return {
    id: 'privacy',
    pathMethods: { '/privacy/export': 'GET', '/privacy/consents': 'GET' },
  }
}

/** For `magicLink`: following the link with `verify({ query })` starts a session. */
export function magicLinkClient(): AuthwardClientPlugin {
  return { id: 'magic-link', sessionRoutes: ['/magic-link/verify'] }
}

/** For `emailOtp`: verifying the email and resetting the password change the session. */
export function emailOtpClient(): AuthwardClientPlugin {
  return {
    id: 'email-otp',
    sessionRoutes: ['/email-otp/verify-email', '/email-otp/reset-password'],
  }
}

/** For `phoneNumber`: verifying a number and resetting the password change the session. */
export function phoneNumberClient(): AuthwardClientPlugin {
  return {
    id: 'phone-number',
    sessionRoutes: ['/phone-number/verify', '/phone-number/reset-password'],
  }
}

/** For `anonymous`: `signIn.anonymous()` posts with no body. */
export function anonymousClient(): AuthwardClientPlugin {
  return { id: 'anonymous', pathMethods: { '/sign-in/anonymous': 'POST' } }
}

/** For `lastLoginMethod`. Read the value with {@link getLastLoginMethod}. */
export function lastLoginMethodClient(): AuthwardClientPlugin {
  return { id: 'last-login-method' }
}

const LOGIN_METHOD_PATTERN = /^[\w-]{1,64}$/

/**
 * How this browser last signed in, such as `email`, `github` or `passkey`, or null.
 * Reads the readable cookie `lastLoginMethod` sets, whatever the cookie prefix.
 * @param cookies a `Cookie` header on the server; defaults to `document.cookie`
 */
export function getLastLoginMethod(cookies?: string): string | null {
  const source = cookies ?? (typeof document === 'undefined' ? '' : document.cookie)
  for (const part of source.split(';')) {
    const [name, ...rest] = part.trim().split('=')
    if (!name?.endsWith('.last_login_method')) continue
    try {
      const value = decodeURIComponent(rest.join('='))
      return LOGIN_METHOD_PATTERN.test(value) ? value : null
    } catch {
      return null
    }
  }
  return null
}

/**
 * For `organization`. Every route already has a typed method; this makes other tabs refetch when
 * the active organization or team changes. Check permissions in the browser with
 * {@link hasPermission} and the same role map you gave the server.
 */
export function organizationClient(): AuthwardClientPlugin {
  return {
    id: 'organization',
    sessionRoutes: [
      '/organization/create',
      '/organization/set-active',
      '/organization/accept-invitation',
      '/organization/leave',
      '/organization/delete',
    ],
  }
}

/** For `apiKey`: `list` reads the signed-in user's keys. Keys are checked on the server. */
export function apiKeyClient(): AuthwardClientPlugin {
  return { id: 'api-key', pathMethods: { '/api-key/list': 'GET' } }
}

/** For `multiSession`: switching or revoking changes which session is active. */
export function multiSessionClient(): AuthwardClientPlugin {
  return {
    id: 'multi-session',
    pathMethods: { '/multi-session/list-device-sessions': 'GET' },
    sessionRoutes: ['/multi-session/set-active', '/multi-session/revoke'],
  }
}

/** For `oneTimeToken`: `generate` posts with no body and `verify` starts a session. */
export function oneTimeTokenClient(): AuthwardClientPlugin {
  return {
    id: 'one-time-token',
    pathMethods: { '/one-time-token/generate': 'POST' },
    sessionRoutes: ['/one-time-token/verify'],
  }
}

/** For `deviceAuthorization`: `/device` reads the request the approval page shows. */
export function deviceAuthorizationClient(): AuthwardClientPlugin {
  return {
    id: 'device-authorization',
    pathMethods: { '/device': 'GET', '/device/code': 'POST', '/device/token': 'POST' },
  }
}

/** For `username`: signing up starts a session and changing the name changes the user. */
export function usernameClient(): AuthwardClientPlugin {
  return { id: 'username', sessionRoutes: ['/sign-up/username', '/username/change'] }
}
