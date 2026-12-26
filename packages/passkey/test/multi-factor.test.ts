import { type AuthPlugin, createEndpoint, requireSession, steppedUpWithin } from '@authward/core'
import { describe, expect, it } from 'vitest'
import { passkey } from '../src'
import { softAuthenticator } from './fixtures/authenticator'
import { BASE, Browser, pluginAuth, signedUp, signIn } from './fixtures/harness'

/** Asks for a second factor unless the first one already was two. */
const secondFactor: AuthPlugin = {
  id: 'second-factor',
  schema: { user: { fields: { twoFactorEnabled: { type: 'boolean', required: false } } } },
  endpoints: {
    stepUpCheck: createEndpoint('/test/step-up', { method: 'GET' }, async (ctx) => {
      const { session } = await requireSession(ctx)
      return { fresh: await steppedUpWithin(ctx, session.id, 600) }
    }),
  },
  signIn: {
    assess: (attempt) =>
      attempt.facts.multiFactor === true ? undefined : { action: 'challenge', reason: 'test' },
  },
}

async function setup() {
  const { auth } = pluginAuth([passkey(), secondFactor], { rateLimit: { enabled: false } })
  const ada = await signedUp(auth)
  const key = await softAuthenticator(BASE, 'app.test')
  const options = await ada.json<never>('/passkey/generate-register-options')
  await ada.json('/passkey/verify-registration', { body: { response: key.create(options.data) } })
  return { auth, ada, key }
}

/** A browser signed in with a verified passkey, after the passkey was added. */
async function passkeySession(
  auth: Awaited<ReturnType<typeof setup>>['auth'],
  key: Awaited<ReturnType<typeof setup>>['key'],
) {
  const browser = new Browser(auth)
  const options = await browser.json<never>('/passkey/generate-authenticate-options')
  const response = await key.get(options.data, { userVerified: true })
  await browser.json('/sign-in/passkey', { body: { response } })
  return browser
}

describe('passkey as a factor', () => {
  it('refuses a step-up with a passkey added in the same session', async () => {
    // Arrange: what a thief with a session cookie would do.
    const { ada, key } = await setup()
    const options = await ada.json<never>('/passkey/step-up-options', { post: true })

    // Act
    const stepped = await ada.json<{ code: string }>('/passkey/verify-step-up', {
      body: { response: await key.get(options.data) },
    })
    const after = await ada.json('/test/step-up')

    // Assert
    expect(stepped.data.code).toBe('SESSION_NOT_FRESH')
    expect(after.data).toEqual({ fresh: false })
  })

  it('needs a second factor to add or remove a passkey once two-factor is on', async () => {
    // Arrange
    const { auth, ada } = await setup()
    const passkeys = await ada.json<{ id: string }[]>('/passkey/list-user-passkeys')
    await (await auth.$context).store.updateMany('user', [], { twoFactorEnabled: true })

    // Act
    const add = await ada.json<{ code: string }>('/passkey/generate-register-options')
    const remove = await ada.json<{ code: string }>('/passkey/delete-passkey', {
      body: { id: passkeys.data[0]?.id },
    })

    // Assert
    expect(add.data.code).toBe('STEP_UP_REQUIRED')
    expect(remove.data.code).toBe('STEP_UP_REQUIRED')
  })

  it('does not take the same unverified passkey twice when two-factor is on', async () => {
    // Arrange
    const { auth, key } = await setup()
    await (await auth.$context).store.updateMany('user', [], { twoFactorEnabled: true })
    const browser = new Browser(auth)
    const options = await browser.json<never>('/passkey/generate-authenticate-options')
    const response = await key.get(options.data, { userVerified: false })

    // Act
    const first = await browser.json('/sign-in/passkey', { body: { response } })

    // Assert: no other method exists here, so the sign-in stops.
    expect(first.data).toMatchObject({ code: 'SIGN_IN_BLOCKED' })
  })

  it('counts a verified passkey as two factors and an unverified one as one', async () => {
    // Arrange
    const { auth, key } = await setup()
    const sign = async (userVerified: boolean) => {
      const browser = new Browser(auth)
      const options = await browser.json<never>('/passkey/generate-authenticate-options')
      const response = await key.get(options.data, { userVerified })
      return browser.json('/sign-in/passkey', { body: { response } })
    }

    // Act
    const verified = await sign(true)
    const presenceOnly = await sign(false)

    // Assert
    expect(verified.data).toHaveProperty('session')
    expect(presenceOnly.data).toMatchObject({ code: 'SIGN_IN_BLOCKED' })
    expect(presenceOnly.data).not.toHaveProperty('session')
  })

  it('passes a password sign-in challenge with a passkey', async () => {
    // Arrange
    const { auth, key } = await setup()
    const browser = new Browser(auth)
    const challenged = await signIn(browser)

    // Act
    const options = await browser.json<never>('/passkey/two-factor-options', { post: true })
    const response = await key.get(options.data)
    const passed = await browser.json('/passkey/verify-two-factor', { body: { response } })

    // Assert
    expect(challenged.data.methods).toContain('passkey')
    expect(passed.status).toBe(200)
    expect(passed.data).toHaveProperty('session')
  })

  it('counts a bad passkey answer against the pending sign-in', async () => {
    // Arrange
    const { auth, key } = await setup()
    const browser = new Browser(auth)
    await signIn(browser)
    const options = await browser.json<never>('/passkey/two-factor-options', { post: true })
    const response = await key.get(options.data, { origin: 'https://evil.test' })

    // Act
    const failed = await browser.json<{ code: string }>('/passkey/verify-two-factor', {
      body: { response },
    })
    const retry = await browser.json<never>('/passkey/two-factor-options', { post: true })
    const second = await browser.json('/passkey/verify-two-factor', {
      body: { response: await key.get(retry.data) },
    })

    // Assert
    expect(failed.data.code).toBe('PASSKEY_VERIFICATION_FAILED')
    expect(second.data).toHaveProperty('session')
  })

  it('offers no passkey to a user without one', async () => {
    // Arrange
    const { auth } = pluginAuth([passkey(), secondFactor], { rateLimit: { enabled: false } })
    const eve = await signedUp(auth)

    // Act
    const options = await eve.json<{ code: string }>('/passkey/step-up-options', { post: true })

    // Assert
    expect(options.data.code).toBe('PASSKEY_NOT_FOUND')
  })

  it('confirms a sensitive change with a passkey step-up', async () => {
    // Arrange
    const { auth, key } = await setup()
    const ada = await passkeySession(auth, key)
    const before = await ada.json('/test/step-up')

    // Act
    const options = await ada.json<never>('/passkey/step-up-options', { post: true })
    const response = await key.get(options.data)
    const stepped = await ada.json('/passkey/verify-step-up', { body: { response } })
    const after = await ada.json('/test/step-up')

    // Assert
    expect(before.data).toEqual({ fresh: false })
    expect(stepped.data).toEqual({ status: true })
    expect(after.data).toEqual({ fresh: true })
  })
})
