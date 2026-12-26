import { describe, expect, it } from 'vitest'
import { fakeAdapter, TEST_SECRET } from '../../test/fixtures/fake-adapter'
import { createAuth } from '../create-auth'
import type { EmailAndPasswordOptions } from '../options/email-password-types'
import { checkNewPassword } from './check-new-password'
import { createScryptHasher } from './hasher'

const hasher = createScryptHasher({ logN: 10 })

async function contextWith(settings: Partial<EmailAndPasswordOptions>, warnings: string[] = []) {
  const auth = createAuth({
    secret: TEST_SECRET,
    database: fakeAdapter(),
    emailAndPassword: { enabled: true, password: hasher, ...settings },
    logger: { level: 'warn', log: (_level, message) => void warnings.push(message) },
  })
  return auth.$context
}

const codeOf = async (run: Promise<void>) =>
  run.then(
    () => 'ok',
    (error) => error.code,
  )
const input = { field: 'password', hints: ['ada'] }

describe('checkNewPassword', () => {
  it('accepts a good password with the default settings', async () => {
    // Arrange
    const context = await contextWith({})

    // Act
    const code = await codeOf(checkNewPassword(context, 'a long passphrase', input))

    // Assert
    expect(code).toBe('ok')
  })

  it('refuses a password over the maximum length', async () => {
    // Arrange
    const context = await contextWith({ maxPasswordLength: 20 })

    // Act
    const code = await codeOf(checkNewPassword(context, 'x'.repeat(21), input))

    // Assert
    expect(code).toBe('VALIDATION_ERROR')
  })

  it('refuses one of the recent passwords', async () => {
    // Arrange
    const context = await contextWith({ minPasswordLength: 8, passwordHistory: 2 })
    const history = [await hasher.hash('newest one!'), await hasher.hash('older one!!')]

    // Act
    const reused = await codeOf(checkNewPassword(context, 'older one!!', { ...input, history }))

    // Assert
    expect(reused).toBe('PASSWORD_REUSED')
  })

  it('refuses common passwords and ones built on the name, email or app name', async () => {
    // Arrange
    const context = await contextWith({ minPasswordLength: 8, contextWords: ['Acme Rockets'] })
    const hints = ['ada.lovelace', 'Ada Lovelace', 'My App']
    const check = (password: string) =>
      codeOf(checkNewPassword(context, password, { field: 'password', hints }))

    // Act
    const results = await Promise.all(
      ['Password', 'sunshine2026!', 'lovelace-1815', 'rockets for all', 'my myapp 1'].map(check),
    )
    const fine = await check('tidal moss under copper')

    // Assert
    expect(results).toEqual([
      'PASSWORD_TOO_WEAK',
      'PASSWORD_TOO_WEAK',
      'PASSWORD_TOO_WEAK',
      'PASSWORD_TOO_WEAK',
      'ok',
    ])
    expect(fine).toBe('ok')
  })

  it('lets common passwords through when blockCommonPasswords is false', async () => {
    // Arrange
    const context = await contextWith({ minPasswordLength: 8, blockCommonPasswords: false })

    // Act
    const code = await codeOf(checkNewPassword(context, 'password123', input))

    // Assert
    expect(code).toBe('ok')
  })

  it('refuses a leaked password and lets one through when the check fails', async () => {
    // Arrange
    const warnings: string[] = []
    const leakedFetch = (async () =>
      new Response('1E4C9B93F3F0682250B6CF8331B7EE68FD8:9')) as typeof fetch
    const failingFetch = (async () => new Response('', { status: 500 })) as typeof fetch
    const leaked = await contextWith({
      minPasswordLength: 8,
      blockCommonPasswords: false,
      checkLeakedPasswords: { fetch: leakedFetch },
    })
    const failing = await contextWith(
      {
        minPasswordLength: 8,
        blockCommonPasswords: false,
        checkLeakedPasswords: { fetch: failingFetch },
      },
      warnings,
    )

    // Act
    const leakedCode = await codeOf(checkNewPassword(leaked, 'password', input))
    const failingCode = await codeOf(checkNewPassword(failing, 'password', input))

    // Assert
    expect(leakedCode).toBe('PASSWORD_LEAKED')
    expect(failingCode).toBe('ok')
    expect(warnings).toContain('The leaked password check could not run.')
  })
})
