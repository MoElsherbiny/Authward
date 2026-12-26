import { describe, expect, it } from 'vitest'
import { emailOtpFlow, magicLinkFlow, phoneOtpFlow, verifyEmailFlow } from '../src'
import { fail, fakeClient, ok } from './fake-client'

describe('magicLinkFlow and verifyEmailFlow', () => {
  it('sends a magic link with the callback', async () => {
    // Arrange
    const client = fakeClient()
    const flow = magicLinkFlow(client, { callbackURL: '/app', email: 'ada@example.com' })
    // Act
    await flow.submit()
    // Assert
    expect(flow.get().step).toBe('sent')
    expect(flow.get().notice).toBe('notices.magicLinkSent')
    expect(client.requests[0]).toMatchObject({
      path: '/sign-in/magic-link',
      body: { email: 'ada@example.com', callbackURL: '/app' },
    })
  })

  it('waits between verification emails', async () => {
    // Arrange
    let now = 1_000
    const client = fakeClient()
    const flow = verifyEmailFlow(client, { email: 'ada@example.com', cooldown: 10, now: () => now })
    // Act
    await flow.submit()
    const left = flow.get().resendIn
    now += 4_000
    const early = await flow.submit()
    const refused = flow.get().error
    now += 6_000
    const later = await flow.submit()
    // Assert
    expect(early).toBe(false)
    expect(left).toBe(10)
    expect(refused?.retryAfter).toBe(6)
    expect(later).toBe(true)
    expect(client.requests.map((r) => r.path)).toEqual([
      '/send-verification-email',
      '/send-verification-email',
    ])
  })

  it('does not start the cooldown when sending failed', async () => {
    // Arrange
    const client = fakeClient()
    const flow = magicLinkFlow(client, { email: 'ada@example.com' })
    client.reply('/sign-in/magic-link', fail('NETWORK_ERROR', 0))
    // Act
    await flow.submit()
    // Assert
    expect(flow.get().error?.message).toBe('errors.network')
    expect(flow.get().resendIn).toBe(0)
  })
})

describe('emailOtpFlow', () => {
  it('sends a code, then signs in with it', async () => {
    // Arrange
    const client = fakeClient()
    const flow = emailOtpFlow(client)
    flow.setField('address', 'ada@example.com')
    // Act
    await flow.sendCode()
    const atCode = flow.get()
    flow.setField('code', ' 12 34 56 ')
    await flow.verify()
    // Assert
    expect(atCode.step).toBe('code')
    expect(atCode.status).toBe('idle')
    expect(flow.get().step).toBe('done')
    expect(client.sessionChanges()).toBe(1)
    expect(client.requests.map((r) => r.body)).toEqual([
      { email: 'ada@example.com', type: 'sign-in' },
      { email: 'ada@example.com', otp: '123456' },
    ])
  })

  it('clears a wrong code and lets the email be changed', async () => {
    // Arrange
    const client = fakeClient()
    const flow = emailOtpFlow(client)
    flow.setField('address', 'ada@example.com')
    await flow.sendCode()
    flow.setField('code', '999999')
    client.reply('/sign-in/email-otp', fail('INVALID_OTP'))
    // Act
    await flow.verify()
    const afterWrong = flow.get()
    flow.changeAddress()
    // Assert
    expect(afterWrong.values.code).toBe('')
    expect(afterWrong.error?.message).toBe('errors.invalidCode')
    expect(flow.get().step).toBe('address')
    expect(flow.get().error).toBeNull()
  })

  it('refuses a code with odd characters before sending', async () => {
    // Arrange
    const client = fakeClient()
    const flow = emailOtpFlow(client)
    flow.setField('address', 'ada@example.com')
    await flow.sendCode()
    flow.setField('code', '12<34>')
    // Act
    await flow.verify()
    // Assert
    expect(flow.get().fieldErrors.code).toBe('fields.invalidCode')
    expect(client.requests).toHaveLength(1)
  })

  it('asks for the second step instead of calling a challenge a sign-in', async () => {
    // Arrange
    const client = fakeClient()
    const flow = emailOtpFlow(client, { address: 'ada@example.com' })
    client.reply('/sign-in/email-otp', ok({ challenge: 'totp', methods: ['totp', 'magic'] }))
    await flow.sendCode()
    flow.setField('code', '123456')
    // Act
    await flow.verify()
    // Assert
    expect(flow.get().step).toBe('two-factor')
    expect(flow.get().data).toEqual({ method: 'totp', methods: ['totp'] })
    expect(client.sessionChanges()).toBe(0)
  })
})

describe('phoneOtpFlow', () => {
  it('cleans the number, checks it, and signs in with the code', async () => {
    // Arrange
    const client = fakeClient()
    const flow = phoneOtpFlow(client, { address: '0100 123' })
    // Act
    await flow.sendCode()
    const refused = flow.get().fieldErrors.address
    flow.setField('address', '+20 (100) 123-4567')
    await flow.sendCode()
    flow.setField('code', '654321')
    await flow.verify()
    // Assert
    expect(refused).toBe('fields.invalidPhone')
    expect(client.requests).toMatchObject([
      { path: '/phone-number/send-otp', body: { phoneNumber: '+201001234567' } },
      { path: '/phone-number/verify', body: { phoneNumber: '+201001234567', code: '654321' } },
    ])
    expect(flow.get().step).toBe('done')
  })
})
