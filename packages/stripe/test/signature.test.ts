import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { verifyStripeSignature } from '../src/index'
import { signatureFor, WEBHOOK_SECRET } from './fake-stripe'
import { app } from './fixture'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('webhook signatures', () => {
  const payload = '{"id":"evt_1"}'
  const check = (header: string | null, secrets = [WEBHOOK_SECRET]) =>
    verifyStripeSignature({ payload, header, secrets, now: new Date() })

  it('accepts any of several v1 signatures and secrets, and ignores other entries', async () => {
    // Arrange
    const good = signatureFor(payload)
    const at = good.slice(2, good.indexOf(','))

    // Act and assert
    expect(await check(good)).toBe(true)
    expect(await check(`${good},v1=${'0'.repeat(64)},v0=x,secret=whsec_*,payload=ab`)).toBe(true)
    expect(await check(good, ['whsec_new', WEBHOOK_SECRET])).toBe(true)
    expect(await check(good.replace('v1=', 'v0='))).toBe(false)
    expect(await check(`t=${at}`)).toBe(false)
    expect(await check(signatureFor('{"id":"evt_2"}'))).toBe(false)
    expect(await check(signatureFor(payload, 'whsec_other'))).toBe(false)
    for (const header of [null, '', 'v1=abc', 't=x,v1=abc']) expect(await check(header)).toBe(false)
  })

  it('refuses a signature older or newer than five minutes', async () => {
    // Arrange
    const now = Math.floor(Date.now() / 1000)

    // Act
    const results = await Promise.all(
      [-301, -299, 299, 301].map((shift) => check(signatureFor(payload, undefined, now + shift))),
    )

    // Assert
    expect(results).toEqual([false, true, true, false])
  })

  it('changes nothing without a good signature', async () => {
    // Arrange
    const { auth, call, fake } = app()

    // Act
    const answers = [
      await call('/stripe/webhook', '{"id":"evt_1","type":"x"}'),
      await call('/stripe/webhook', 'not json', '', {
        'stripe-signature': signatureFor('not json'),
      }),
    ]

    // Assert
    expect(answers.map(({ data }) => data.code)).toEqual([
      'STRIPE_INVALID_SIGNATURE',
      'STRIPE_INVALID_SIGNATURE',
    ])
    expect(await (await auth.$context).store.count('stripeEvent')).toBe(0)
    expect(fake.requests).toEqual([])
  })
})
