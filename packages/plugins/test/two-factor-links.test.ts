import { describe, expect, it } from 'vitest'
import { twoFactor } from '../src/two-factor/plugin'
import { Browser, pluginAuth, signedUp } from './fixtures/harness'
import { enableTotp } from './fixtures/two-factor'

describe('two-factor and email links', () => {
  it('asks for the second factor when a verification link would sign the user in', async () => {
    // Arrange
    const links: string[] = []
    const { auth } = pluginAuth([twoFactor()], {
      emailVerification: {
        sendVerificationEmail: (data) => void links.push(data.url),
        autoSignInAfterVerification: true,
      },
    })
    await enableTotp(await signedUp(auth))
    await new Browser(auth).call('/send-verification-email', {
      body: { email: 'ada@example.com' },
    })
    const fresh = new Browser(auth)

    // Act
    const opened = await fresh.call(String(links.at(-1)).replace('http://app.test/api/auth', ''))

    // Assert
    expect(links).toHaveLength(1)
    expect(opened.status).toBe(200)
    expect(fresh.has('session_token')).toBe(false)
  })
})
