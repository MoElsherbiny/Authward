import { describe, expect, it } from 'vitest'
import { anonymous } from '../src/anonymous/plugin'
import { lastLoginMethod } from '../src/last-login-method/plugin'
import { phoneNumber } from '../src/phone-number/plugin'
import { twoFactor } from '../src/two-factor/plugin'
import { Browser, pluginAuth, signedUp } from './fixtures/harness'

const plugins = () =>
  [
    twoFactor({ issuer: 'Test' }),
    phoneNumber({ sendOTP: () => undefined }),
    anonymous(),
    lastLoginMethod({ storeInDatabase: true }),
  ] as const

const forged = {
  twoFactorEnabled: true,
  phoneNumber: '+15555550100',
  phoneNumberVerified: true,
  isAnonymous: true,
  lastLoginMethod: 'forged',
}

type Me = { user: Record<string, unknown> }

describe('fields that plugins add to the user', () => {
  it('are ignored when sent to sign-up', async () => {
    // Arrange
    const { auth } = pluginAuth(plugins())
    const browser = new Browser(auth)

    // Act
    await browser.call('/sign-up/email', {
      body: { name: 'Mal', email: 'mal@example.com', password: 'a-Long-passw0rd!', ...forged },
    })
    const me = await browser.json<Me>('/get-session')

    // Assert
    expect(me.data.user).toMatchObject({
      twoFactorEnabled: false,
      phoneNumberVerified: false,
      isAnonymous: false,
    })
    expect(me.data.user.phoneNumber ?? null).toBeNull()
  })

  it('are ignored when sent to update-user, so two-factor cannot be switched off', async () => {
    // Arrange
    const { auth } = pluginAuth(plugins())
    const browser = await signedUp(auth)
    const context = await auth.$context
    const before = await browser.json<Me>('/get-session')
    const id = String(before.data.user.id)
    await context.store.update('user', [{ field: 'id', value: id }], { twoFactorEnabled: true })

    // Act
    const response = await browser.call('/update-user', {
      body: { name: 'Still Ada', ...forged, twoFactorEnabled: false },
    })
    const row = await context.store.findOne<Record<string, unknown>>('user', [
      { field: 'id', value: id },
    ])

    // Assert
    expect(response.status).toBe(200)
    expect(row).toMatchObject({
      name: 'Still Ada',
      twoFactorEnabled: true,
      phoneNumberVerified: false,
      isAnonymous: false,
    })
    expect(row?.lastLoginMethod).not.toBe('forged')
  })
})
