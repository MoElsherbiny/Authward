import { type AnyEndpoint, type AuthPlugin, coreEndpoints } from '@authward/core'
import { describe, expect, it } from 'vitest'
import * as plugins from '../../src'

const quiet = () => undefined

/** Every endpoint of the first-party plugins that add routes. */
function endpoints(): AnyEndpoint[] {
  const list: AuthPlugin[] = [
    plugins.admin(),
    plugins.anonymous(),
    plugins.apiKey(),
    plugins.auditLog(),
    plugins.deviceAuthorization({ clients: { tv: { name: 'TV' } }, verificationURI: '/device' }),
    plugins.emailOtp({ sendVerificationOTP: quiet }),
    plugins.magicLink({ sendMagicLink: quiet }),
    plugins.multiSession(),
    plugins.oneTimeToken(),
    plugins.organization(),
    plugins.phoneNumber({ sendOTP: quiet }),
    plugins.privacy(),
    plugins.scim(),
    plugins.sso(),
    plugins.ssoSetup(),
    plugins.trustedDevices(),
    plugins.twoFactor(),
    plugins.username(),
    plugins.webhooks(),
  ]
  return list.flatMap((plugin) => Object.values(plugin.endpoints ?? {}))
}

const pathsWhere = (test: (endpoint: AnyEndpoint) => boolean): string[] =>
  [
    ...new Set(
      endpoints()
        .filter(test)
        .map((e) => e.path),
    ),
  ].sort()

/** Reads that change nothing. Add a new `GET` here only after checking that it does not. */
const READ_ONLY =
  /\/(permissions|list|get|query|export|verify|portal|links|deliveries|endpoints|connections|domains|tokens|consents|device)(-[a-z-]+)?$|^\/scim\/v2/

/** Routes that work without a session: they prove who someone is, or carry their own secret. */
const SIGN_IN =
  /^\/(sign-in|sign-up|callback|scim\/v2|sso-setup\/portal|device\/(code|token)|magic-link|email-otp|username\/available)(\/|$)|(request-password-reset|\/reset-password|send-verification-email|send-otp|send-sms|\/verify)$/

describe('marks on sensitive endpoints', () => {
  it('blocks impersonation on every GET that is not a known read', () => {
    // Act
    const unmarked = pathsWhere(
      ({ config, path }) =>
        config.method === 'GET' &&
        !config.serverOnly &&
        !config.blockImpersonation &&
        !READ_ONLY.test(path),
    )

    // Assert
    expect(unmarked).toEqual([])
  })

  it('decides for every change whether an app may open it to an impersonating admin', () => {
    // Act: everything here may be opened with impersonationAllowedPaths. A new route shows up
    // in this list until someone marks it or accepts it: it must give no access to anyone.
    const openable = [
      ...Object.values(coreEndpoints as Record<string, AnyEndpoint>),
      ...endpoints(),
    ]
      .filter(({ config }) => config.method !== 'GET' && !config.serverOnly)
      .filter(({ config }) => !(config.blockImpersonation || config.stepUp))
      .filter(({ config }) => !config.allowImpersonation)
      .map(({ path }) => path)
      .filter((path) => !SIGN_IN.test(path))

    // Assert
    expect([...new Set(openable)].sort()).toEqual([
      '/organization/cancel-invitation',
      '/organization/create',
      '/organization/create-team',
      '/organization/delete-role',
      '/organization/leave',
      '/organization/reject-invitation',
      '/organization/remove-member',
      '/organization/remove-team',
      '/organization/remove-team-member',
      '/organization/update',
      '/organization/update-team',
    ])
  })

  it('asks for step-up wherever a way into the account changes', () => {
    // Act
    const marked = pathsWhere(({ config }) => config.stepUp === true)

    // Assert
    expect(marked).toEqual([
      '/api-key/create',
      '/api-key/rotate',
      '/device/approve',
      '/organization/delete',
      '/phone-number/verify',
      '/two-factor/disable',
      '/two-factor/enable',
      '/two-factor/generate-backup-codes',
      '/two-factor/get-totp-uri',
      '/username/change',
    ])
  })
})
