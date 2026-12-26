import { describe, expect, it } from 'vitest'
import { emailAuth, PASSWORD, request, sessionCookie, signUp } from './fixtures/email-auth'

const NEW_PASSWORD = 'a brand new passphrase'
const EMAIL = 'ada@example.com'

/**
 * An auth instance that logs everything, down to debug, into one list of lines. Its hooks
 * log each raw request and response, as a careless plugin or app might.
 */
function loggedAuth() {
  const lines: string[] = []
  const setup = emailAuth({
    hooks: {
      before: (ctx) => {
        ctx.context.logger.debug('Request', {
          body: ctx.body,
          headers: Object.fromEntries(ctx.headers),
        })
        return undefined
      },
      after: (ctx) => {
        ctx.context.logger.info(`Answered ${JSON.stringify(ctx.result)}`, {
          result: ctx.result,
          headers: Object.fromEntries(ctx.responseHeaders),
        })
        return undefined
      },
    },
    logger: {
      level: 'debug',
      log: (level, message, data) => void lines.push(`${level} ${message} ${JSON.stringify(data)}`),
    },
  })
  return { ...setup, lines }
}

describe('logs', () => {
  it('never hold a password, token or full email through a whole account lifecycle', async () => {
    // Arrange
    const { auth, outbox, lines } = loggedAuth()
    const { cookie } = await signUp(auth)
    const sessionToken = decodeURIComponent(cookie.split('=')[1] ?? '').split('.')[0] ?? ''

    // Act
    await auth.handler(
      request('/sign-in/email', { body: { email: EMAIL, password: 'wrong guess here' } }),
    )
    const signedIn = await auth.handler(
      request('/sign-in/email', { body: { email: EMAIL, password: PASSWORD } }),
    )
    await auth.handler(request('/request-password-reset', { body: { email: EMAIL } }))
    const resetToken = outbox.reset[0]?.token ?? ''
    await auth.handler(
      request('/reset-password', {
        body: { token: 'not-a-real-token', newPassword: NEW_PASSWORD },
      }),
    )
    await auth.handler(
      request('/reset-password', { body: { token: resetToken, newPassword: NEW_PASSWORD } }),
    )
    await auth.handler(request('/sign-out', { body: {}, cookie: sessionCookie(signedIn) }))
    const all = lines.join('\n')

    // Assert
    expect(lines.length).toBeGreaterThan(10)
    expect(sessionToken.length).toBeGreaterThan(10)
    expect(resetToken.length).toBeGreaterThan(10)
    for (const secret of [
      PASSWORD,
      NEW_PASSWORD,
      'wrong guess here',
      sessionToken,
      resetToken,
      EMAIL,
    ])
      expect(all).not.toContain(secret)
  })
})
