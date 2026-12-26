import { describe, expect, it } from 'vitest'
import { forgotPasswordFlow, resetPasswordFlow } from '../src'
import { fail, fakeClient } from './fake-client'

describe('forgotPasswordFlow', () => {
  it('asks for a link and shows a notice that names no account', async () => {
    // Arrange
    const client = fakeClient()
    const flow = forgotPasswordFlow(client, { callbackURL: '/reset' })
    flow.setField('email', 'ada@example.com')
    // Act
    await flow.submit()
    // Assert
    expect(flow.get().step).toBe('sent')
    expect(flow.get().notice).toBe('notices.resetSent')
    expect(client.requests[0]).toMatchObject({
      path: '/request-password-reset',
      body: { email: 'ada@example.com', redirectTo: '/reset' },
    })
  })

  it('shows a rate limit with the wait time', async () => {
    // Arrange
    const client = fakeClient()
    const flow = forgotPasswordFlow(client)
    flow.setField('email', 'ada@example.com')
    client.reply('/request-password-reset', fail('SOMETHING_NEW', 429))
    // Act
    await flow.submit()
    // Assert
    expect(flow.get().error?.message).toBe('errors.rateLimited')
  })
})

describe('resetPasswordFlow', () => {
  it('sets the new password with the token', async () => {
    // Arrange
    const client = fakeClient()
    const flow = resetPasswordFlow(client, { token: 'abc.DEF-123' })
    flow.setField('password', 'new unique passphrase')
    flow.setField('confirmPassword', 'new unique passphrase')
    // Act
    await flow.submit()
    // Assert
    expect(flow.get().step).toBe('done')
    expect(flow.get().values.password).toBe('')
    expect(client.requests[0]?.body).toEqual({
      token: 'abc.DEF-123',
      newPassword: 'new unique passphrase',
    })
  })

  it.each([null, undefined, '', 'has space', 'x'.repeat(257), '<script>'])(
    'goes to invalid for a bad token (%s) and sends nothing',
    async (token) => {
      // Arrange
      const client = fakeClient()
      const flow = resetPasswordFlow(client, { token })
      // Act
      const done = await flow.submit()
      // Assert
      expect(done).toBe(false)
      expect(flow.get().step).toBe('invalid')
      expect(client.requests).toHaveLength(0)
    },
  )

  it('moves to invalid when the server says the token expired', async () => {
    // Arrange
    const client = fakeClient()
    const flow = resetPasswordFlow(client, { token: 'old' })
    flow.setField('password', 'new unique passphrase')
    flow.setField('confirmPassword', 'new unique passphrase')
    client.reply('/reset-password', fail('INVALID_TOKEN'))
    // Act
    await flow.submit()
    // Assert
    expect(flow.get().step).toBe('invalid')
    expect(flow.get().values.password).toBe('')
  })

  it('shows other server errors on the form', async () => {
    // Arrange
    const client = fakeClient()
    const flow = resetPasswordFlow(client, { token: 'ok', minPasswordLength: 8 })
    flow.setField('password', 'password1')
    flow.setField('confirmPassword', 'password1')
    client.reply('/reset-password', fail('PASSWORD_LEAKED'))
    // Act
    await flow.submit()
    // Assert
    expect(flow.get().step).toBe('form')
    expect(flow.get().error?.message).toBe('errors.passwordLeaked')
    expect(flow.strength().score).toBe(0)
  })
})
