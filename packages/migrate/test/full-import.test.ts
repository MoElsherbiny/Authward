import { importTwoFactor, totpCode } from '@authward/plugins'
import { describe, expect, it } from 'vitest'
import { fromBetterAuth, fromFirebase, importUsers } from '../src'
import { app, BASE, betterAuth, everything, TOTP } from './full-app'

async function post(auth: ReturnType<typeof app>, path: string, body: unknown, cookie = '') {
  const response = await auth.handler(
    new Request(`${BASE}/api/auth${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: BASE, cookie },
      body: JSON.stringify(body),
    }),
  )
  const cookies = response.headers.getSetCookie().map((line) => line.split(';')[0])
  return { status: response.status, cookie: cookies.join('; '), data: await response.json() }
}

describe('importing everything a user had', () => {
  it('keeps phone, username, role, ban, own fields and the authenticator app', async () => {
    // Arrange
    const auth = everything()
    const { store } = await auth.$context

    // Act
    const result = await importUsers(auth, fromBetterAuth(betterAuth), { importTwoFactor })
    const ada = await store.findOne<Record<string, unknown>>('user', [
      { field: 'id', value: 'ada' },
    ])
    const signIn = await post(auth, '/sign-in/username', { username: 'ADA_l', password: 'engine' })
    const challenge = await post(auth, '/sign-in/email', {
      email: 'ada@example.com',
      password: 'engine',
    })
    const code = await totpCode(new TextEncoder().encode(TOTP), Date.now())
    const verified = await post(auth, '/two-factor/verify', { code }, challenge.cookie)
    const eve = await store.findOne('user', [{ field: 'id', value: 'eve' }])
    const past = await store.findOne('user', [{ field: 'id', value: 'past' }])

    // Assert
    expect(result).toMatchObject({ created: 3, failed: [], dropped: [] })
    expect(ada).toMatchObject({
      username: 'ada_l',
      phoneNumber: '+15551234567',
      phoneNumberVerified: true,
      role: 'admin',
      plan: 'pro',
      twoFactorEnabled: true,
      createdAt: new Date(1_700_000_000_000),
    })
    expect(signIn.data).toMatchObject({ challenge: expect.anything() })
    expect(challenge.data).toMatchObject({ challenge: expect.anything() })
    expect(verified.status).toBe(200)
    expect(eve).toMatchObject({ banned: true, banReason: 'spam' })
    expect(past).toMatchObject({ banned: false })
  })

  it('reports everything an app without those plugins loses, and leaves banned users out', async () => {
    // Arrange
    const auth = app()

    // Act
    const result = await importUsers(auth, fromBetterAuth(betterAuth))

    // Assert
    expect(result.created).toBe(2)
    expect(result.skipped).toEqual([{ id: 'eve', email: 'eve@example.com', reason: 'banned' }])
    expect(result.droppedCounts).toEqual({
      'phone-number': 1,
      username: 1,
      role: 1,
      password: 1,
      'two-factor': 1,
    })
    expect(result.dropped[0]).toMatchObject({ id: 'ada', why: expect.stringContaining('plugin') })
    expect(JSON.stringify(result)).not.toContain(TOTP)
  })

  it('imports users who only have a phone number, and names the ones it can’t', async () => {
    // Arrange
    const users = fromFirebase({
      users: [
        { localId: 'f1', phoneNumber: '+15550000001', createdAt: '1700000000000' },
        {
          localId: 'f2',
          email: 'x@example.com',
          disabled: true,
          mfaInfo: [{ mfaEnrollmentId: 'm' }],
        },
      ],
    })
    const auth = everything()

    // Act
    const kept = await importUsers(auth, users)
    const lost = await importUsers(app(), users)
    const row = await (await auth.$context).store.findOne<{ email: string }>('user', [
      { field: 'id', value: 'f1' },
    ])

    // Assert
    expect(kept).toMatchObject({ created: 2, droppedCounts: { 'two-factor': 1 } })
    expect(kept.withoutSignInMethod.map(({ id }) => id)).toEqual(['f2'])
    expect(row).toMatchObject({ phoneNumberVerified: true, emailVerified: false })
    expect(row?.email).toMatch(/@no-email\.invalid$/)
    expect(lost.skipped).toEqual([
      { id: 'f1', phoneNumber: '+15550000001', reason: 'no-email' },
      { id: 'f2', email: 'x@example.com', reason: 'banned' },
    ])
  })

  it('reports progress and finishes a run that stopped halfway', async () => {
    // Arrange
    const auth = app()
    const users = Array.from({ length: 450 }, (_, index) => ({
      id: `u${index}`,
      email: `u${index}@example.com`,
      name: 'U',
      emailVerified: true,
    }))
    const seen: number[] = []
    await importUsers(auth, users.slice(0, 210))

    // Act
    const result = await importUsers(auth, users, {
      concurrency: 10,
      onProgress: ({ done }) => void seen.push(done),
    })

    // Assert
    expect(result.created).toBe(240)
    expect(result.skipped.filter(({ reason }) => reason === 'exists')).toHaveLength(210)
    expect(seen.at(-1)).toBe(450)
  })
})
