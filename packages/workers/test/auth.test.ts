import { createAuth, createScryptHasher, toTables } from '@authward/core'
import { getMigrations } from '@authward/kysely'
import { describe, expect, it } from 'vitest'
import { CLOUDFLARE_IP_HEADERS, workersAuth } from '../src/auth-for'
import { d1Adapter } from '../src/d1-adapter'
import { durableObjectRateLimit, durableObjectStorage } from '../src/store-client'
import { fakeD1, fakeStoreNamespace } from './fakes'

const BASE = 'https://app.test'
const SECRET = 'q7Zr2mVx9LpK4tWc8NbH3sYd6FjG1uEa5RoTiXwM0'

interface Env {
  readonly DB: ReturnType<typeof fakeD1>
  readonly AUTH_STORE: ReturnType<typeof fakeStoreNamespace>['namespace']
}

const getAuth = workersAuth((env: Env) =>
  createAuth({
    secret: SECRET,
    baseURL: BASE,
    database: d1Adapter(env.DB),
    secondaryStorage: durableObjectStorage(env.AUTH_STORE),
    rateLimit: { store: durableObjectRateLimit(env.AUTH_STORE) },
    advanced: { ipAddressHeaders: CLOUDFLARE_IP_HEADERS },
    emailAndPassword: { enabled: true, password: createScryptHasher({ logN: 10 }) },
  }),
)

async function worker() {
  const env: Env = { DB: fakeD1(), AUTH_STORE: fakeStoreNamespace().namespace }
  const auth = getAuth(env)
  const adapter = auth.options.database as ReturnType<typeof d1Adapter>
  const tables = toTables(auth.schema)
  await (await getMigrations(adapter.kysely, { type: 'sqlite', tables, ids: 'string' })).run()
  const fetch = (path: string, body?: unknown, headers: Record<string, string> = {}) =>
    auth.handler(
      new Request(`${BASE}/api/auth${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          'content-type': 'application/json',
          origin: BASE,
          'cf-connecting-ip': '198.51.100.7',
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  return { env, auth, fetch }
}

describe('Authward on Workers', () => {
  it('builds one instance per env', () => {
    // Arrange
    const env: Env = { DB: fakeD1(), AUTH_STORE: fakeStoreNamespace().namespace }

    // Act
    const first = getAuth(env)
    const again = getAuth(env)
    const other = getAuth({ ...env })

    // Assert
    expect(again).toBe(first)
    expect(other).not.toBe(first)
  })

  it('signs up, keeps the session in the Durable Object and signs out everywhere at once', async () => {
    // Arrange
    const { fetch, env } = await worker()
    const signUp = await fetch('/sign-up/email', {
      email: 'ada@example.com',
      password: 'correct horse battery',
      name: 'Ada',
    })
    const cookie = signUp.headers.get('set-cookie')?.split(';')[0] ?? ''

    // Act
    const before = await (await fetch('/get-session', undefined, { cookie })).json()
    await fetch('/sign-out', {}, { cookie })
    const after = await (await fetch('/get-session', undefined, { cookie })).json()

    // Assert
    expect(signUp.status).toBe(200)
    expect(before?.user?.email).toBe('ada@example.com')
    expect(after).toBeNull()
    expect(env.DB.sql.some((sql) => /insert into "user"/i.test(sql))).toBe(true)
  })

  it('limits sign-in tries across the Worker with the Durable Object counters', async () => {
    // Arrange
    const { fetch } = await worker()
    const body = { email: 'nobody@example.com', password: 'wrong password here' }

    // Act
    const codes: number[] = []
    for (let i = 0; i < 4; i += 1) codes.push((await fetch('/sign-in/email', body)).status)

    // Assert
    expect(codes.slice(0, 3).every((code) => code === 401)).toBe(true)
    expect(codes[3]).toBe(429)
  })
})
