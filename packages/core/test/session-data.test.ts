import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import { createAuth } from '../src/create-auth'
import type { AuthOptions } from '../src/options/types'
import { startSession } from '../src/session/start-session'
import { emailAuth, request, signUp } from './fixtures/email-auth'
import { fakeAdapter, TEST_SECRET } from './fixtures/fake-adapter'
import { fakeStorage } from './fixtures/fake-storage'

const additionalFields = {
  workspaceId: { type: 'string', required: false },
  locale: { type: 'string', required: false, input: true },
  theme: { type: 'string', defaultValue: 'light' },
  verifiedAt: { type: 'date', required: false },
} as const

const stores: [string, () => Partial<AuthOptions>][] = [
  ['the database', () => ({})],
  ['secondary storage only', () => ({ secondaryStorage: fakeStorage(() => Date.now()) })],
  [
    'both',
    () => ({
      secondaryStorage: fakeStorage(() => Date.now()),
      session: { storeSessionInDatabase: true },
    }),
  ],
]

const read = async (auth: ReturnType<typeof emailAuth>['auth'], cookie: string) =>
  (await auth.handler(request('/get-session', { cookie }))).json()

describe.each(stores)('custom session fields in %s', (_name, store) => {
  function setup() {
    const { session, ...rest } = store()
    return emailAuth({
      ...rest,
      session: {
        ...session,
        additionalFields,
        initialFields: ({ userId }) => ({ workspaceId: `home-of-${userId}` }),
      },
    })
  }

  it('fills them from defaults and initialFields', async () => {
    // Arrange
    const { auth } = setup()
    const { cookie } = await signUp(auth)

    // Act
    const me = await read(auth, cookie)

    // Assert
    expect(me.session.theme).toBe('light')
    expect(me.session.workspaceId).toBe(`home-of-${me.user.id}`)
  })

  it('lets a client set only the fields marked input', async () => {
    // Arrange
    const { auth } = setup()
    const { cookie } = await signUp(auth)
    const update = (body: unknown) => auth.handler(request('/update-session', { cookie, body }))

    // Act
    const allowed = await update({ locale: 'ar' })
    const refused = await Promise.all(
      [{ workspaceId: 'x' }, { userId: 'x' }, { locale: 5 }].map(update),
    )
    const me = await read(auth, cookie)

    // Assert
    expect(allowed.status).toBe(200)
    expect(refused.map((response) => response.status)).toEqual([400, 400, 400])
    expect(me.session.locale).toBe('ar')
    expect(me.session.workspaceId).not.toBe('x')
  })

  it('lets the server set any extra field, dates included, and keeps them on rotation', async () => {
    // Arrange
    const { auth } = setup()
    const { cookie } = await signUp(auth)
    const before = await read(auth, cookie)
    const verifiedAt = new Date('2026-12-01T00:00:00Z')

    // Act
    await auth.api.setSessionFields({
      body: { sessionId: before.session.id, fields: { workspaceId: 'w2', verifiedAt } },
    })
    const context = await auth.$context
    const stored = await context.sessions.findById(before.session.id)
    if (!stored) throw new Error('the session is gone')
    const rotated = await context.sessions.rotate(stored, { ipAddress: null, userAgent: null })

    // Assert
    expect(rotated.session).toMatchObject({ workspaceId: 'w2', theme: 'light', verifiedAt })
  })
})

describe('session.extend', () => {
  it('adds typed values to getSession, but cannot replace the session or user', async () => {
    // Arrange
    const extend = vi.fn(async (data: { user: { email: string } }) => ({
      permissions: [`read:${data.user.email}`],
      user: 'replaced',
    }))
    const { auth } = emailAuth({ session: { extend, cookieCache: { enabled: true } } })
    const { cookie } = await signUp(auth)

    // Act
    const me = await read(auth, cookie)

    // Assert
    expect(me.permissions).toEqual(['read:ada@example.com'])
    expect(me.user.email).toBe('ada@example.com')
  })

  it('types the answer of auth.api.getSession', () => {
    // Arrange
    const typed = createAuth({
      secret: TEST_SECRET,
      database: fakeAdapter(),
      session: { extend: async () => ({ permissions: ['read'] }) },
    })
    type Answer = NonNullable<Awaited<ReturnType<typeof typed.api.getSession>>>

    // Assert
    expectTypeOf<Answer['permissions']>().toEqualTypeOf<string[]>()
    expectTypeOf<Answer['user']['email']>().toEqualTypeOf<string>()
  })
})

describe('startSession', () => {
  it('takes values for extra fields, and refuses ones that do not exist', async () => {
    // Arrange
    const { auth } = emailAuth({ session: { additionalFields } })
    await signUp(auth)
    const context = await auth.$context
    const user = await context.store.findOne<{ id: string }>('user', [])
    const ctx = { context, headers: new Headers(), request: undefined, setHeader: () => {} }

    // Act
    const session = await startSession(ctx, user?.id ?? '', { data: { workspaceId: 'w1' } })
    const unknown = startSession(ctx, user?.id ?? '', { data: { tokenHash: 'x' } })

    // Assert
    expect(session).toMatchObject({ workspaceId: 'w1' })
    await expect(unknown).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
  })
})

describe('changing session.expiresIn', () => {
  it('keeps extending sessions made before it was raised, but not deliberately short ones', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const DAY = 86_400
    const make = (database: ReturnType<typeof fakeAdapter>, expiresIn: number) =>
      createAuth({ secret: TEST_SECRET, database, session: { expiresIn } }).$context
    const adapter = fakeAdapter()
    const before = await make(adapter, 7 * DAY)
    const meta = { ipAddress: null, userAgent: null }
    const normal = await before.sessions.create('u1', meta)
    const short = await before.sessions.create('u1', meta, { expiresIn: 5 * DAY })
    vi.setSystemTime(Date.now() + 3 * DAY * 1000)

    // Act
    const after = await make(adapter, 30 * DAY)
    const results = await Promise.all(
      [normal, short].map(({ session }) => after.sessions.refreshIfDue(session)),
    )
    vi.useRealTimers()

    // Assert
    expect(results.map((result) => result.refreshed)).toEqual([true, false])
  })
})
