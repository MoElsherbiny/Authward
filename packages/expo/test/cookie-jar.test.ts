import { passkey } from '@authward/passkey'
import { trustedDevices, twoFactor } from '@authward/plugins'
import { describe, expect, it } from 'vitest'
import { createExpoClient, memoryTokens, type TokenStore } from '../src/index'
import { BASE, expoAuth, jarFetch } from './harness'

const PASSWORD = 'correct horse battery staple'
const ADA = { email: 'ada@example.com', password: PASSWORD }

function app(tokens: TokenStore = memoryTokens()) {
  const codes: string[] = []
  const { auth } = expoAuth(undefined, {
    emailAndPassword: { enabled: true },
    plugins: [
      twoFactor({ method: 'email-otp', otp: { sendCode: ({ code }) => void codes.push(code) } }),
      trustedDevices(),
      passkey({ rpID: 'api.example' }),
    ],
  })
  const native = jarFetch(auth)
  const client = createExpoClient({ baseURL: BASE, tokens, fetch: native.fetch })
  const send = (path: string, body: unknown = {}) =>
    client.$fetch<Record<string, unknown>>({ path, method: 'POST', body })
  return { auth, native, client, send, codes, tokens }
}

describe('an app whose fetch has a cookie jar and sends no Origin', () => {
  it('signs up, changes the password and signs out, with the jar left empty', async () => {
    // Arrange
    const { native, send, tokens } = app()

    // Act
    const signUp = await send('/sign-up/email', { ...ADA, name: 'Ada' })
    const change = await send('/change-password', {
      currentPassword: PASSWORD,
      newPassword: 'another long pass phrase',
    })
    const update = await send('/update-user', { name: 'Ada L.' })
    const signOut = await send('/sign-out')

    // Assert
    expect([signUp.error, change.error, update.error, signOut.error]).toEqual([
      null,
      null,
      null,
      null,
    ])
    expect(native.jar.size).toBe(0)
    expect(native.sent.some((headers) => headers.has('cookie'))).toBe(false)
    expect(await tokens.get()).toBeNull()
  })

  it('finishes a two-factor sign-in, whose pending step a browser keeps in a cookie', async () => {
    // Arrange
    const { send, codes, tokens } = app()
    await send('/sign-up/email', { ...ADA, name: 'Ada' })
    await send('/two-factor/enable', { password: PASSWORD, method: 'email-otp' })
    await send('/sign-out')

    // Act
    const first = await send('/sign-in/email', ADA)
    const second = await send('/two-factor/verify', { code: codes.at(-1), trustDevice: true })

    // Assert
    expect(first.data?.challenge).toBe('email-otp')
    expect(second.error).toBeNull()
    expect(await tokens.get()).not.toBeNull()
  })

  it('remembers a trusted device after a restart, through the token store', async () => {
    // Arrange
    let saved: string | null = null
    const tokens: TokenStore = {
      ...memoryTokens(),
      getState: async () => saved,
      setState: async (state) => {
        saved = state
      },
    }
    const { send, codes, native } = app(tokens)
    await send('/sign-up/email', { ...ADA, name: 'Ada' })
    await send('/two-factor/enable', { password: PASSWORD, method: 'email-otp' })
    await send('/sign-out')
    await send('/sign-in/email', ADA)
    await send('/two-factor/verify', { code: codes.at(-1), trustDevice: true })
    await send('/sign-out')

    // Act
    const restarted = createExpoClient({ baseURL: BASE, tokens, fetch: native.fetch })
    const again = await restarted.$fetch<Record<string, unknown>>({
      path: '/sign-in/email',
      method: 'POST',
      body: ADA,
    })

    // Assert
    expect(again.data?.challenge).toBeUndefined()
    expect(again.data?.user).toBeDefined()
    expect(saved).not.toContain('session_token')
  })

  it('carries the passkey challenge to the next request', async () => {
    // Arrange
    const { client, native } = app()

    // Act
    const options = await client.$fetch({
      path: '/passkey/generate-authenticate-options',
      method: 'GET',
    })
    await client.$fetch({ path: '/get-session', method: 'GET' })

    // Assert
    expect(options.error).toBeNull()
    expect(native.sent.at(-1)?.get('x-authward-state')).toMatch(/passkey/)
    expect(native.jar.size).toBe(0)
  })
})
