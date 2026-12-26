import { describe, expect, it } from 'vitest'
import {
  anonymousClient,
  auditLogClient,
  deviceAuthorizationClient,
  emailOtpClient,
  getLastLoginMethod,
  lastLoginMethodClient,
  magicLinkClient,
  phoneNumberClient,
  trustedDevicesClient,
  twoFactorClient,
} from '../src/client'

describe('client plugins', () => {
  it('tell the client the methods it cannot guess and the routes that start a session', () => {
    // Arrange
    const plugins = [twoFactorClient(), trustedDevicesClient(), auditLogClient()]

    // Act
    const ids = plugins.map((plugin) => plugin.id)

    // Assert
    expect(ids).toEqual(['two-factor', 'trusted-devices', 'audit-log'])
    expect(plugins[0]?.sessionRoutes).toEqual([
      '/two-factor/verify',
      '/two-factor/confirm',
      '/two-factor/disable',
    ])
    expect(plugins[0]?.pathMethods?.['/two-factor/send-otp']).toBe('POST')
    expect(plugins[1]?.pathMethods?.['/trusted-devices/list']).toBe('GET')
    expect(plugins[2]?.pathMethods?.['/audit-log/list']).toBe('GET')
  })
})

describe('client plugins for passwordless sign-in', () => {
  it('mark the routes that start a session and the bodiless posts', () => {
    // Arrange
    const plugins = [
      magicLinkClient(),
      emailOtpClient(),
      phoneNumberClient(),
      anonymousClient(),
      lastLoginMethodClient(),
    ]

    // Act
    const routes = plugins.flatMap((plugin) => plugin.sessionRoutes ?? [])

    // Assert
    expect(routes).toEqual([
      '/magic-link/verify',
      '/email-otp/verify-email',
      '/email-otp/reset-password',
      '/phone-number/verify',
      '/phone-number/reset-password',
    ])
    expect(plugins[3]?.pathMethods?.['/sign-in/anonymous']).toBe('POST')
    expect(twoFactorClient().pathMethods?.['/two-factor/send-sms']).toBe('POST')
  })

  it('read the last sign-in method from any cookie prefix', () => {
    // Arrange
    const header = 'theme=dark; __Secure-authward.last_login_method=github; other=1'

    // Act
    const found = getLastLoginMethod(header)
    const missing = getLastLoginMethod('theme=dark')
    const noDocument = getLastLoginMethod()

    // Assert
    expect(found).toBe('github')
    expect(missing).toBeNull()
    expect(noDocument).toBeNull()
  })
})

describe('client plugin for the device flow', () => {
  it('reads the approval request with GET', () => {
    // Arrange and Act
    const plugin = deviceAuthorizationClient()

    // Assert
    expect(plugin.pathMethods?.['/device']).toBe('GET')
  })
})
