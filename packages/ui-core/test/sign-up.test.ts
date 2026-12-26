import { describe, expect, it } from 'vitest'
import { signUpFlow } from '../src'
import { fail, fakeClient, ok } from './fake-client'

function filled(options = {}) {
  const client = fakeClient()
  const flow = signUpFlow(client, options)
  flow.setField('name', ' Ada ')
  flow.setField('email', 'ada@example.com')
  flow.setField('password', 'a long passphrase')
  flow.setField('confirmPassword', 'a long passphrase')
  return { client, flow }
}

describe('signUpFlow', () => {
  it('signs in when the server says so', async () => {
    // Arrange
    const { client, flow } = filled({ callbackURL: '/welcome' })
    client.reply('/sign-up/email', ok({ user: { id: 'u1' }, signedIn: true }))
    // Act
    await flow.submit()
    // Assert
    expect(flow.get().step).toBe('done')
    expect(flow.get().values.password).toBe('')
    expect(flow.get().values.confirmPassword).toBe('')
    expect(client.sessionChanges()).toBe(1)
    expect(client.requests[0]?.body).toEqual({
      name: 'Ada',
      email: 'ada@example.com',
      password: 'a long passphrase',
      callbackURL: '/welcome',
    })
  })

  it('asks to check email when verification comes first', async () => {
    // Arrange
    const { client, flow } = filled()
    client.reply('/sign-up/email', ok({ user: null, signedIn: false }))
    // Act
    await flow.submit()
    // Assert
    expect(flow.get().step).toBe('check-email')
    expect(flow.get().notice).toBe('notices.checkEmail')
  })

  it('goes to signed-up when the account is made but not signed in', async () => {
    // Arrange
    const { client, flow } = filled()
    client.reply('/sign-up/email', ok({ user: { id: 'u1' }, signedIn: false }))
    // Act
    await flow.submit()
    // Assert
    expect(flow.get().step).toBe('signed-up')
    expect(client.sessionChanges()).toBe(0)
  })

  it('checks length and the confirmation before sending', async () => {
    // Arrange
    const { client, flow } = filled({ minPasswordLength: 20 })
    flow.setField('confirmPassword', 'something else')
    // Act
    await flow.submit()
    // Assert
    expect(client.requests).toHaveLength(0)
    expect(flow.get().fieldErrors).toEqual({
      password: 'fields.passwordTooShort',
      confirmPassword: 'fields.passwordsDontMatch',
    })
  })

  it('skips the confirmation when turned off', async () => {
    // Arrange
    const { client, flow } = filled({ confirmPassword: false })
    flow.setField('confirmPassword', '')
    // Act
    await flow.submit()
    // Assert
    expect(client.requests).toHaveLength(1)
  })

  it('marks fields the server rejected', async () => {
    // Arrange
    const { client, flow } = filled()
    client.reply(
      '/sign-up/email',
      fail('VALIDATION_ERROR', 400, {
        issues: [
          { path: ['email'], message: 'bad' },
          { path: ['other'], message: 'x' },
        ],
      }),
    )
    // Act
    await flow.submit()
    // Assert
    expect(flow.get().fieldErrors).toEqual({ email: 'fields.invalid' })
    expect(flow.get().error?.message).toBe('errors.checkFields')
  })

  it('clears a field error when the field changes', async () => {
    // Arrange
    const { flow } = filled()
    flow.setField('name', '')
    await flow.submit()
    // Act
    flow.setField('name', 'Ada')
    // Assert
    expect(flow.get().fieldErrors.name).toBeUndefined()
  })

  it('scores the current password', () => {
    // Arrange
    const { flow } = filled()
    // Act
    const strength = flow.strength()
    // Assert
    expect(strength.score).toBeGreaterThanOrEqual(2)
  })
})
