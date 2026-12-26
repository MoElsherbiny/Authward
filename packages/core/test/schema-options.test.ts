import { describe, expect, it } from 'vitest'
import { createAuth } from '../src/create-auth'
import type { AdapterSetup } from '../src/storage/adapter'
import { emailAuth, PASSWORD, request } from './fixtures/email-auth'
import { fakeAdapter, TEST_SECRET } from './fixtures/fake-adapter'

const additionalFields = {
  company: { type: 'string', required: true },
  plan: { type: 'string', required: false, defaultValue: 'free' },
  seats: { type: 'number', required: false },
  role: { type: 'string', required: false, input: false, defaultValue: 'member' },
} as const

function signUpWith(auth: ReturnType<typeof emailAuth>['auth'], extra: Record<string, unknown>) {
  return auth.handler(
    request('/sign-up/email', {
      body: { name: 'Ada', email: 'ada@example.com', password: PASSWORD, ...extra },
    }),
  )
}

describe('additional user fields', () => {
  it('stores extra fields from sign-up and fills defaults', async () => {
    // Arrange
    const { auth, adapter } = emailAuth({ user: { additionalFields } })

    // Act
    const response = await signUpWith(auth, { company: 'Acme', seats: 3 })

    // Assert
    expect(response.status).toBe(200)
    expect(adapter.tables.user?.[0]).toMatchObject({
      company: 'Acme',
      plan: 'free',
      seats: 3,
      role: 'member',
    })
  })

  it('never takes server-only fields from the request', async () => {
    // Arrange
    const { auth, adapter } = emailAuth({ user: { additionalFields } })

    // Act
    await signUpWith(auth, { company: 'Acme', role: 'admin', emailVerified: true })

    // Assert
    expect(adapter.tables.user?.[0]).toMatchObject({ role: 'member', emailVerified: false })
  })

  it('lists every missing or wrongly typed field', async () => {
    // Arrange
    const { auth, adapter } = emailAuth({ user: { additionalFields } })

    // Act
    const response = await signUpWith(auth, { seats: 'three' })
    const body = await response.json()

    // Assert
    expect(response.status).toBe(400)
    expect(body.code).toBe('VALIDATION_ERROR')
    expect(body.issues).toEqual([
      { path: ['body', 'company'], message: 'Required' },
      { path: ['body', 'seats'], message: 'Expected a number' },
    ])
    expect(adapter.tables.user ?? []).toHaveLength(0)
  })
})

describe('custom table and column names', () => {
  it('stores rows under the names the app chose', async () => {
    // Arrange
    const { auth, adapter } = emailAuth({
      models: {
        user: { modelName: 'users', fields: { emailVerified: 'email_verified' } },
        session: { modelName: 'user_sessions', fields: { userId: 'user_id' } },
      },
    })

    // Act
    const response = await signUpWith(auth, {})
    const cookie = response.headers.get('set-cookie')?.split(';')[0] ?? ''
    const me = await (await auth.handler(request('/get-session', { cookie }))).json()

    // Assert
    expect(adapter.tables.users?.[0]).toMatchObject({ email_verified: false })
    expect(adapter.tables.user_sessions?.[0]?.user_id).toBe(adapter.tables.users?.[0]?.id)
    expect(me.user).toMatchObject({ email: 'ada@example.com', emailVerified: false })
  })

  it('refuses names that are not safe identifiers', () => {
    // Arrange
    const build = () =>
      createAuth({
        secret: TEST_SECRET,
        database: fakeAdapter(),
        models: { user: { modelName: 'users; drop table x' } },
      })

    // Act and assert
    expect(build).toThrow('models.user.modelName')
  })
})

describe('adapter setup', () => {
  it('tells the adapter about every table and the id kind', () => {
    // Arrange
    const seen: AdapterSetup[] = []
    const adapter = { ...fakeAdapter(), setup: (setup: AdapterSetup) => void seen.push(setup) }

    // Act
    createAuth({ secret: TEST_SECRET, database: adapter, advanced: { generateId: 'serial' } })

    // Assert
    expect(seen[0]?.ids).toBe('serial')
    expect(seen[0]?.tables.map((table) => table.name)).toEqual([
      'user',
      'session',
      'account',
      'verification',
    ])
  })
})
