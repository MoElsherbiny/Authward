import { describe, expect, it, vi } from 'vitest'
import { twoFactorFlow } from '../src'
import { fail, fakeClient, ok } from './fake-client'

describe('twoFactorFlow', () => {
  const challenge = { method: 'totp', methods: ['totp', 'email-otp', 'backup-code'] }

  it('verifies the code and tells the session store', async () => {
    // Arrange
    const client = fakeClient()
    const flow = twoFactorFlow(client, { challenge })
    flow.setField('code', '123 456')
    // Act
    await flow.submit(true)
    // Assert
    expect(client.requests[0]).toMatchObject({
      path: '/two-factor/verify',
      body: { code: '123456', method: 'totp', trustDevice: true },
    })
    expect(flow.get().step).toBe('done')
    expect(client.sessionChanges()).toBe(1)
  })

  it('clears a wrong code so it is typed again', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/two-factor/verify', fail('INVALID_TWO_FACTOR_CODE'))
    const flow = twoFactorFlow(client, { challenge })
    flow.setField('code', '000000')
    // Act
    const verified = await flow.submit()
    // Assert
    expect(verified).toBe(false)
    expect(flow.get().values.code).toBe('')
    expect(flow.get().error?.message).toBe('errors.invalidCode')
  })

  it('switches only to methods the challenge allows', () => {
    // Arrange
    const flow = twoFactorFlow(fakeClient(), { challenge })
    // Act
    const answers = [flow.switchMethod('backup-code'), flow.switchMethod('sms')]
    // Assert
    expect(answers).toEqual([true, false])
    expect(flow.get().data?.method).toBe('backup-code')
  })

  it('sends a code only for methods that have one, then counts the wait down', async () => {
    // Arrange
    vi.useFakeTimers()
    const client = fakeClient()
    const flow = twoFactorFlow(client, { challenge })
    // Act
    await flow.sendCode()
    const none = client.requests.length
    flow.switchMethod('email-otp')
    await flow.sendCode()
    const waits = [flow.get().resendIn]
    await vi.advanceTimersByTimeAsync(10_000)
    waits.push(flow.get().resendIn)
    await flow.sendCode()
    const refused = flow.get().error
    await vi.advanceTimersByTimeAsync(20_000)
    waits.push(flow.get().resendIn)
    // Assert
    expect(none).toBe(0)
    expect(client.requests.map((r) => r.path)).toEqual(['/two-factor/send-otp'])
    expect(waits).toEqual([30, 20, 0])
    expect(refused).toMatchObject({ code: 'TOO_MANY_REQUESTS', retryAfter: 20 })
    expect(flow.get().error).toBeNull()
    vi.useRealTimers()
  })

  it('passes the step with a passkey', async () => {
    // Arrange
    const passkey = vi.fn(async () => ok({ user: {} }))
    const flow = twoFactorFlow(fakeClient(), {
      challenge: { method: 'passkey', methods: ['passkey'] },
      passkey,
    })
    // Act
    await flow.passkey()
    // Assert
    expect(passkey).toHaveBeenCalledWith({ use: 'two-factor' })
    expect(flow.get().step).toBe('done')
  })
})
