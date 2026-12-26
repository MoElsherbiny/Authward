import { describe, expect, it } from 'vitest'
import { passkey } from '../src'
import { resolvePasskey } from '../src/service'
import { softAuthenticator } from './fixtures/authenticator'
import { BASE, pluginAuth, signedUp } from './fixtures/harness'

describe('passkey options', () => {
  it('fills in defaults and accepts one origin or many', () => {
    // Act
    const defaults = resolvePasskey({})
    const one = resolvePasskey({ origin: 'https://app.test' })
    const many = resolvePasskey({ origin: ['https://a.test', 'https://b.test'] })

    // Assert
    expect(defaults).toMatchObject({ attestation: 'none', maxPasskeys: 20, origin: undefined })
    expect(one.origin).toEqual(['https://app.test'])
    expect(many.origin).toHaveLength(2)
  })

  it('uses the configured relying party and origins', async () => {
    // Arrange
    const { auth } = pluginAuth(
      [passkey({ rpID: 'app.test', rpName: 'Acme', origin: 'https://login.app.test' })],
      { rateLimit: { enabled: false } },
    )
    const ada = await signedUp(auth)
    const key = await softAuthenticator('https://login.app.test', 'app.test')

    // Act
    const options = await ada.json<{ rp: { id: string; name: string } }>(
      '/passkey/generate-register-options',
    )
    const added = await ada.json('/passkey/verify-registration', {
      body: { response: key.create(options.data as never) },
    })
    const fromBase = await softAuthenticator(BASE, 'app.test')
    const again = await ada.json<never>('/passkey/generate-register-options')
    const refused = await ada.json<{ code: string }>('/passkey/verify-registration', {
      body: { response: fromBase.create(again.data) },
    })

    // Assert
    expect(options.data.rp).toEqual({ id: 'app.test', name: 'Acme' })
    expect(added.status).toBe(200)
    expect(refused.data.code).toBe('PASSKEY_VERIFICATION_FAILED')
  })
})
