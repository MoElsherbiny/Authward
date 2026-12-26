import { describe, expect, it } from 'vitest'
import { errorFromQuery, signInFlow } from '../src'
import { fail, fakeClient, ok } from './fake-client'

function filled(client = fakeClient()) {
  const flow = signInFlow(client, { callbackURL: '/home' })
  flow.setField('email', ' ada@example.com ')
  flow.setField('password', 'correct horse')
  return { client, flow }
}

describe('signInFlow', () => {
  it('signs in, clears the password and tells the session store', async () => {
    // Arrange
    const { client, flow } = filled()
    // Act
    const done = await flow.submit()
    // Assert
    expect(done).toBe(true)
    expect(flow.get().step).toBe('done')
    expect(flow.get().values.password).toBe('')
    expect(client.sessionChanges()).toBe(1)
    expect(client.requests[0]).toMatchObject({
      path: '/sign-in/email',
      method: 'POST',
      body: { email: 'ada@example.com', password: 'correct horse', callbackURL: '/home' },
    })
  })

  it('sends nothing while a field fails its check', async () => {
    // Arrange
    const client = fakeClient()
    const flow = signInFlow(client)
    flow.setField('email', 'not-an-email')
    // Act
    const done = await flow.submit()
    // Assert
    expect(done).toBe(false)
    expect(client.requests).toHaveLength(0)
    expect(flow.get().fieldErrors).toEqual({
      email: 'fields.invalidEmail',
      password: 'fields.required',
    })
    expect(flow.get().error?.message).toBe('errors.checkFields')
  })

  it('maps a server error to a message key and never keeps raw server text', async () => {
    // Arrange
    const { client, flow } = filled()
    client.reply('/sign-in/email', fail('INVALID_EMAIL_OR_PASSWORD', 401))
    // Act
    await flow.submit()
    // Assert
    expect(flow.get().status).toBe('error')
    expect(flow.get().error).toEqual({
      code: 'INVALID_EMAIL_OR_PASSWORD',
      status: 401,
      message: 'errors.invalidCredentials',
    })
    expect(JSON.stringify(flow.get())).not.toContain('raw server text')
    expect(client.sessionChanges()).toBe(0)
  })

  it('refuses a second submit while the first is in flight', async () => {
    // Arrange
    const { client, flow } = filled()
    let release: () => void = () => undefined
    client.reply(
      '/sign-in/email',
      () =>
        new Promise((resolve) => {
          release = () => resolve(ok({}))
        }),
    )
    // Act
    const first = flow.submit()
    const second = await flow.submit()
    release()
    // Assert
    expect(second).toBe(false)
    expect(await first).toBe(true)
    expect(client.requests).toHaveLength(1)
  })

  it('ignores an answer that arrives after reset', async () => {
    // Arrange
    const { client, flow } = filled()
    let release: () => void = () => undefined
    client.reply(
      '/sign-in/email',
      () =>
        new Promise((resolve) => {
          release = () => resolve(ok({}))
        }),
    )
    // Act
    const pending = flow.submit()
    flow.reset()
    release()
    // Assert
    expect(await pending).toBe(false)
    expect(flow.get().step).toBe('credentials')
    expect(flow.get().status).toBe('idle')
  })

  it('turns a thrown error into a generic message', async () => {
    // Arrange
    const { client, flow } = filled()
    client.reply('/sign-in/email', () => Promise.reject(new Error('secret detail')))
    // Act
    await flow.submit()
    // Assert
    expect(flow.get().error).toEqual({ code: 'UNEXPECTED', status: 0, message: 'errors.generic' })
  })

  it('moves to two-factor and hands the challenge over', async () => {
    // Arrange
    const { client, flow } = filled()
    client.reply('/sign-in/email', ok({ challenge: 'totp', methods: ['totp', 'backup-code'] }))
    // Act
    await flow.submit()
    // Assert
    expect(flow.get()).toMatchObject({
      step: 'two-factor',
      status: 'idle',
      values: { password: '' },
      data: { methods: ['totp', 'backup-code'], method: 'totp' },
    })
    expect(client.sessionChanges()).toBe(0)
  })

  it('sends a username to its own route, and only when usernames are on', async () => {
    // Arrange
    const client = fakeClient()
    const on = signInFlow(client, { username: true })
    const off = signInFlow(client)
    for (const flow of [on, off]) {
      flow.setField('email', ' ada ')
      flow.setField('password', 'pw')
    }
    // Act
    await on.submit()
    await off.submit()
    // Assert
    expect(client.requests).toHaveLength(1)
    expect(client.requests[0]).toMatchObject({
      path: '/sign-in/username',
      body: { username: 'ada', password: 'pw' },
    })
    expect(off.get().fieldErrors.email).toBe('fields.invalidEmail')
  })

  it('sends the verification email again after EMAIL_NOT_VERIFIED', async () => {
    // Arrange
    const { client, flow } = filled()
    client.reply('/sign-in/email', fail('EMAIL_NOT_VERIFIED', 403))
    // Act
    const before = flow.canResend()
    await flow.submit()
    const after = flow.canResend()
    await flow.resendVerification()
    // Assert
    expect([before, after]).toEqual([false, true])
    expect(client.requests[1]).toMatchObject({
      path: '/send-verification-email',
      body: { email: 'ada@example.com', callbackURL: '/home' },
    })
    expect(flow.get()).toMatchObject({ notice: 'notices.verificationSent', resendIn: 60 })
  })

  it('starts with the error a redirect brought back', () => {
    // Act
    const flow = signInFlow(fakeClient(), { error: errorFromQuery('state_mismatch') })
    // Assert
    expect(flow.get().error?.message).toBe('errors.startAgain')
  })
})
