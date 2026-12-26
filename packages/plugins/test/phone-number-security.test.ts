import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { anonymous } from '../src/anonymous/plugin'
import { phoneNumber } from '../src/phone-number/plugin'
import type { PhoneOtpData } from '../src/phone-number/types'
import { clearPendingChallenges } from '../src/shared/challenges'
import { checkOtp, issueOtp } from '../src/shared/otp'
import { Browser, PASSWORD, pluginAuth, signedUp, signIn } from './fixtures/harness'

const NUMBER = '+14155550123'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-21T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('phone-number & shared OTP security', () => {
  it('revokes prior credentials and sessions when claiming an unverified phone number', async () => {
    // Arrange
    const sent: PhoneOtpData[] = []
    const { auth, events } = pluginAuth(
      [phoneNumber({ sendOTP: (data) => void sent.push(data) })],
      { rateLimit: { enabled: false } },
    )
    const attacker = await signedUp(auth)
    const context = await auth.$context
    const me = (await attacker.json<{ user: { id: string } }>('/get-session')).data.user
    // Pre-planted unverified phone (e.g., from migration)
    await context.store.update('user', [{ field: 'id', value: me.id }], {
      phoneNumber: NUMBER,
      phoneNumberVerified: false,
    })

    // Act: real phone owner verifies the number via SMS OTP
    const victim = new Browser(auth)
    await victim.call('/phone-number/send-otp', { body: { phoneNumber: NUMBER } })
    const verified = await victim.json<{ user: { id: string; phoneNumberVerified: boolean } }>(
      '/phone-number/verify',
      { body: { phoneNumber: NUMBER, code: sent.at(-1)?.code } },
    )
    const attackerSession = await attacker.json<unknown>('/get-session')
    const attackerSignIn = await signIn(new Browser(auth), PASSWORD)

    // Assert
    expect(verified.status).toBe(200)
    expect(verified.data.user.phoneNumberVerified).toBe(true)
    expect(attackerSession.data).toBeNull()
    expect(attackerSignIn.status).toBe(401)
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'user.credentials-removed',
        detail: expect.objectContaining({ reason: 'phone-proven' }),
      }),
    )
  })

  it('keys phone-verify OTPs per user so another user cannot overwrite or steal them', async () => {
    // Arrange
    const sent: PhoneOtpData[] = []
    const { auth } = pluginAuth([phoneNumber({ sendOTP: (data) => void sent.push(data) })], {
      rateLimit: { enabled: false },
    })
    const alice = new Browser(auth)
    await alice.call('/sign-up/email', {
      body: { name: 'Alice', email: 'alice@example.com', password: PASSWORD },
    })
    const bob = new Browser(auth)
    await bob.call('/sign-up/email', {
      body: { name: 'Bob', email: 'bob@example.com', password: PASSWORD },
    })

    // Act: Alice requests OTP, Bob also requests OTP for the same number
    await alice.call('/phone-number/send-otp', { body: { phoneNumber: NUMBER } })
    const aliceCode = sent.at(-1)?.code ?? ''
    await bob.call('/phone-number/send-otp', { body: { phoneNumber: NUMBER } })
    const bobStealsAlice = await bob.json<{ code: string }>('/phone-number/verify', {
      body: { phoneNumber: NUMBER, code: aliceCode },
    })
    const aliceVerifies = await alice.json<{ status: boolean }>('/phone-number/verify', {
      body: { phoneNumber: NUMBER, code: aliceCode },
    })

    // Assert
    expect(bobStealsAlice.status).toBe(400)
    expect(aliceVerifies.status).toBe(200)
  })

  it('caps anonymous guest SMS pumping across rotated guest accounts when signUpOnVerification is unset', async () => {
    // Arrange
    const sent: PhoneOtpData[] = []
    const { auth } = pluginAuth(
      [anonymous(), phoneNumber({ sendOTP: (data) => void sent.push(data) })],
      { rateLimit: { enabled: false } },
    )
    const statuses: number[] = []

    // Act: attacker rotates fresh guest sessions from one IP to pump distinct numbers
    for (let i = 0; i < 5; i++) {
      const guest = new Browser(auth, { 'x-real-ip': '198.51.100.77' })
      await guest.call('/sign-in/anonymous', { post: true })
      const res = await guest.json('/phone-number/send-otp', {
        body: { phoneNumber: `+1415555010${i}` },
      })
      statuses.push(res.status)
    }

    // Assert: blocked well before 5 sends across fresh guests
    expect(sent.length).toBeLessThanOrEqual(3)
    expect(statuses.at(-1)).toBe(429)
  })

  it('purges all matching OTP rows on lock and use even if concurrent rows exist', async () => {
    // Arrange
    const { auth } = pluginAuth([phoneNumber({ sendOTP: () => undefined })])
    const context = await auth.$context
    const code1 = await issueOtp(context, 'test-otp', 'subj', { length: 6, expiresIn: 300 })
    // Simulate an older orphaned row left behind by a concurrent race
    await context.store.create('verification', {
      identifier: 'test-otp:subj',
      valueHash: 'orphan-hash-1',
      createdAt: new Date(Date.now() - 1000),
      expiresAt: new Date(Date.now() + 300_000),
      attempts: 0,
    })

    // Act 1: consuming via use() deletes both rows
    const ok = await checkOtp(context, 'test-otp', 'subj', code1, 3)
    expect(ok.result).toBe('ok')
    if (ok.result === 'ok') expect(await ok.use()).toBe(true)
    const afterUse = await context.store.findMany('verification', {
      where: [{ field: 'identifier', value: 'test-otp:subj' }],
    })

    // Act 2: locking deletes all matching rows
    await issueOtp(context, 'test-otp', 'subj2', { length: 6, expiresIn: 300 })
    await context.store.create('verification', {
      identifier: 'test-otp:subj2',
      valueHash: 'orphan-hash-2',
      expiresAt: new Date(Date.now() + 300_000),
      attempts: 0,
    })
    const locked = await checkOtp(context, 'test-otp', 'subj2', '000000', 1)
    const afterLock = await context.store.findMany('verification', {
      where: [{ field: 'identifier', value: 'test-otp:subj2' }],
    })

    // Assert
    expect(afterUse).toHaveLength(0)
    expect(locked.result).toBe('locked')
    expect(afterLock).toHaveLength(0)
  })

  it('paginates clearPendingChallenges beyond 100 rows without touching other users', async () => {
    // Arrange
    const { auth } = pluginAuth([])
    const context = await auth.$context
    const expiresAt = new Date(Date.now() + 600_000)
    for (let i = 0; i < 150; i++)
      await context.store.create('verification', {
        identifier: `sign-in-challenge:password:id${i}:victim-1`,
        valueHash: `h-v-${i}`,
        expiresAt,
      })
    for (let i = 0; i < 5; i++)
      await context.store.create('verification', {
        identifier: `sign-in-challenge:password:o${i}:other-2`,
        valueHash: `h-o-${i}`,
        expiresAt,
      })

    // Act
    await clearPendingChallenges(context, 'victim-1')
    const remaining = await context.store.findMany<{ identifier: string }>('verification', {
      limit: 500,
    })

    // Assert
    expect(remaining).toHaveLength(5)
    expect(remaining.every((r) => r.identifier.endsWith(':other-2'))).toBe(true)
  })
})
