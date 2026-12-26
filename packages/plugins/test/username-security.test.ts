import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Extra, usernameAuth } from './fixtures/username'

const verifying: Extra = {
  emailAndPassword: { enabled: true, requireEmailVerification: true },
  emailVerification: { sendVerificationEmail: () => {} },
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-21T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('username hidden-conflict squatting defense', () => {
  it('hides email conflict briefly without allowing 30-day username squatting', async () => {
    // Arrange
    const { signUp, available } = usernameAuth({}, verifying)
    await signUp('ada')

    // Act: attacker attempts sign-up with taken email + coveted unclaimed username
    const conflict = await signUp('coveted-name')
    const rightAfter = await available('coveted-name')
    vi.advanceTimersByTime(20 * 60_000) // 20 minutes later (not 30 days!)
    const later = await available('coveted-name')
    const legit = await signUp('coveted-name', { email: 'legit@example.com' })

    // Assert
    expect(conflict.status).toBe(200)
    expect(rightAfter.data).toEqual({ available: false, reason: 'taken' })
    expect(later.data).toEqual({ available: true })
    expect(legit.status).toBe(200)
  })
})
