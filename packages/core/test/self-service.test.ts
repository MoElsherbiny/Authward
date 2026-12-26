import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ChangeEmailConfirmationData } from '../src/options/email-password-types'
import { confirmLink, emailAuth, openLink, PASSWORD, request, signUp } from './fixtures/email-auth'

afterEach(() => {
  vi.useRealTimers()
})

const HOUR = 3600
const signUpRequest = () =>
  request('/sign-up/email', {
    body: { name: 'Ada', email: 'ada@example.com', password: PASSWORD },
  })

/** An instance where the current address must approve an email change. */
async function confirmingAuth(verified = true) {
  const confirmations: ChangeEmailConfirmationData[] = []
  const setup = emailAuth({
    user: {
      changeEmail: {
        enabled: true,
        sendChangeEmailConfirmation: (data) => void confirmations.push(data),
      },
    },
  })
  const { cookie } = await signUp(setup.auth)
  const row = setup.adapter.tables.user?.[0]
  if (row) row.emailVerified = verified
  return { ...setup, cookie, confirmations }
}

describe('change email with approval from the current address', () => {
  it('asks the current address first, then verifies the new one', async () => {
    // Arrange
    const { auth, adapter, cookie, confirmations, outbox } = await confirmingAuth()

    // Act
    await auth.handler(request('/change-email', { cookie, body: { newEmail: 'new@b.co' } }))
    const sentBeforeApproval = outbox.verification.length
    const approved = await auth.handler(openLink(confirmations[0]?.url, cookie))
    const reused = await auth.handler(openLink(confirmations[0]?.url, cookie))
    await auth.handler(confirmLink(outbox.verification.at(-1)?.url))

    // Assert
    expect(confirmations[0]).toMatchObject({ newEmail: 'new@b.co' })
    expect(confirmations[0]?.user.email).toBe('ada@example.com')
    expect(sentBeforeApproval).toBe(0)
    expect(approved.status).toBe(200)
    expect(reused.status).toBe(400)
    expect(adapter.tables.user?.[0]).toMatchObject({ email: 'new@b.co', emailVerified: true })
  })

  it('stops working once the current address has changed', async () => {
    // Arrange
    const { auth, adapter, cookie, confirmations } = await confirmingAuth()
    await auth.handler(request('/change-email', { cookie, body: { newEmail: 'new@b.co' } }))
    const row = adapter.tables.user?.[0]
    if (row) row.email = 'other@b.co'

    // Act
    const response = await auth.handler(
      new Request(`${confirmations[0]?.url ?? ''}&callbackURL=/settings`),
    )

    // Assert
    expect(response.headers.get('location')).toBe('/settings?error=INVALID_TOKEN')
  })

  it('skips the approval step for an unverified current address', async () => {
    // Arrange
    const { auth, cookie, confirmations, outbox } = await confirmingAuth(false)

    // Act
    await auth.handler(request('/change-email', { cookie, body: { newEmail: 'new@b.co' } }))

    // Assert
    expect(confirmations).toHaveLength(0)
    expect(outbox.verification.at(-1)?.user.email).toBe('new@b.co')
  })

  it('refuses a token made for another purpose', async () => {
    // Arrange
    const { auth, outbox } = emailAuth({
      emailAndPassword: { enabled: true, requireEmailVerification: true },
    })
    await auth.handler(signUpRequest())
    const token = outbox.verification[0]?.token ?? ''

    // Act
    const response = await auth.handler(request(`/change-email/confirm?token=${token}`))

    // Assert
    expect(response.status).toBe(400)
  })
})

/** An instance that keeps deleted accounts for a day. */
function graceAuth() {
  return emailAuth({ user: { deleteUser: { enabled: true, gracePeriod: 24 * HOUR } } })
}

describe('delete account with a grace period', () => {
  it('signs the user out and keeps the account until the period ends', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-01T00:00:00Z') })
    const { auth, adapter } = graceAuth()
    const { cookie } = await signUp(auth)

    // Act
    await auth.handler(request('/delete-user', { cookie, body: {} }))
    const session = await (await auth.handler(request('/get-session', { cookie }))).json()
    const early = await auth.api.purgeExpired()
    vi.setSystemTime(new Date('2027-01-02T00:00:01Z'))
    const due = await auth.api.purgeExpired()

    // Assert
    expect(session).toBeNull()
    expect(early.deletedUsers).toBe(0)
    expect(due).toMatchObject({ deletedUsers: 1, deletedTokens: 0, more: false })
    expect(adapter.tables.user).toHaveLength(0)
  })

  it('lets the user sign in again, see the date and cancel', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-01T00:00:00Z') })
    const { auth, adapter } = graceAuth()
    const first = await signUp(auth)
    await auth.handler(request('/delete-user', { cookie: first.cookie, body: {} }))
    const signIn = await auth.handler(
      request('/sign-in/email', {
        body: { email: 'ada@example.com', password: PASSWORD },
      }),
    )
    const cookie = signIn.headers.getSetCookie()[0]?.split(';')[0] ?? ''

    // Act
    const status = await (await auth.handler(request('/delete-user/status', { cookie }))).json()
    const cancel = await (
      await auth.handler(request('/delete-user/cancel', { cookie, body: {} }))
    ).json()
    vi.setSystemTime(new Date('2027-01-03T00:00:00Z'))
    await auth.api.purgeExpired()

    // Assert
    expect(status.deleteAt).toBe('2027-01-02T00:00:00.000Z')
    expect(cancel).toEqual({ cancelled: true })
    expect(adapter.tables.user).toHaveLength(1)
  })

  it('keeps the first date when asked twice', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-01T00:00:00Z') })
    const { auth } = graceAuth()
    const first = await signUp(auth)
    await auth.handler(request('/delete-user', { cookie: first.cookie, body: {} }))
    vi.setSystemTime(new Date('2027-01-01T12:00:00Z'))
    const signIn = await auth.handler(
      request('/sign-in/email', {
        body: { email: 'ada@example.com', password: PASSWORD },
      }),
    )
    const cookie = signIn.headers.getSetCookie()[0]?.split(';')[0] ?? ''

    // Act
    await auth.handler(request('/delete-user', { cookie, body: {} }))
    const date = await auth.api.purgeExpired()

    // Assert
    expect(date.deletedUsers).toBe(0)
    vi.setSystemTime(new Date('2027-01-02T00:00:01Z'))
    expect((await auth.api.purgeExpired()).deletedUsers).toBe(1)
  })

  it('also deletes expired single-use tokens, and stays off HTTP', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-01T00:00:00Z') })
    const { auth } = emailAuth({
      emailAndPassword: { enabled: true, requireEmailVerification: true },
    })
    await auth.handler(signUpRequest())
    vi.setSystemTime(new Date('2027-01-03T00:00:00Z'))

    // Act
    const overHttp = await auth.handler(request('/maintenance/purge-expired', { body: {} }))
    const purged = await auth.api.purgeExpired()

    // Assert
    expect(overHttp.status).toBe(404)
    expect(purged).toMatchObject({ deletedUsers: 0, deletedTokens: 1, more: false })
  })

  it('refuses a grace period outside 1 hour to 90 days', () => {
    // Arrange
    const make = (gracePeriod: number) => () =>
      emailAuth({ user: { deleteUser: { enabled: true, gracePeriod } } })

    // Act + Assert
    expect(make(60)).toThrow(/gracePeriod/)
    expect(make(91 * 24 * HOUR)).toThrow(/gracePeriod/)
  })
})
