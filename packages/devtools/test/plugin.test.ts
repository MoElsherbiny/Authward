import { createAuth, createScryptHasher, emitEvent, isAuthwardError } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
import { describe, expect, it } from 'vitest'
import { devtools } from '../src/plugin'
import type { DevtoolsOptions, DevtoolsState } from '../src/types'

const BASE = 'http://app.test'

function setup(
  options: DevtoolsOptions = { enabled: true },
  extra: Partial<Parameters<typeof createAuth>[0]> = {},
) {
  return createAuth({
    secret: 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM',
    database: memoryAdapter(),
    baseURL: BASE,
    emailAndPassword: { enabled: true, password: createScryptHasher({ logN: 10 }) },
    ...extra,
    plugins: [devtools(options)],
  })
}

type Auth = ReturnType<typeof setup>

/** Signs up a user and returns their session cookie. */
async function signUp(auth: Auth, name: string): Promise<string> {
  const response = await auth.handler(
    new Request(`${BASE}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { origin: BASE, 'content-type': 'application/json' },
      body: JSON.stringify({
        name,
        email: `${name}@example.com`,
        password: 'correct horse battery',
      }),
    }),
  )
  return response.headers
    .getSetCookie()
    .map((header) => header.slice(0, header.indexOf(';')))
    .join('; ')
}

function state(auth: Auth, cookie?: string): Promise<Response> {
  return auth.handler(
    new Request(`${BASE}/api/auth/devtools/state`, { headers: cookie ? { cookie } : {} }),
  )
}

describe('devtools plugin', () => {
  it('shows the signed-in user their session, plugins and own events', async () => {
    // Arrange
    const auth = setup()
    const ada = await signUp(auth, 'ada')
    await signUp(auth, 'grace')

    // Act
    const response = await state(auth, ada)
    const body = (await response.json()) as DevtoolsState

    // Assert
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(body.user.email).toBe('ada@example.com')
    expect(body.plugins).toEqual(['devtools'])
    expect(body.settings).toMatchObject({ basePath: '/api/auth', rateLimit: true })
    expect(body.events.map((event) => event.type)).toContain('user.created')
    expect(JSON.stringify(body)).not.toContain('grace')
  })

  it('never returns a token, password hash or secret', async () => {
    // Arrange
    const auth = setup()
    const cookie = await signUp(auth, 'ada')
    const token = cookie.split('; ')[0]?.split('=')[1] ?? ''

    // Act
    const text = await (await state(auth, cookie)).text()

    // Assert
    expect(token.length).toBeGreaterThan(10)
    expect(text).not.toContain(token.split('.')[0])
    expect(text).not.toMatch(/tokenHash|passwordHash|secret|\$scrypt\$/)
  })

  it('answers 401 without a session and 404 when turned off', async () => {
    // Arrange
    const on = setup()
    const off = setup({ enabled: false })
    const cookie = await signUp(off, 'ada')

    // Act
    const anonymous = await state(on)
    const disabled = await state(off, cookie)

    // Assert
    expect(anonymous.status).toBe(401)
    expect(disabled.status).toBe(404)
  })

  it('keeps only the newest events', async () => {
    // Arrange
    const auth = setup({ enabled: true, maxEvents: 1 })
    const cookie = await signUp(auth, 'ada')

    // Act
    const body = (await (await state(auth, cookie)).json()) as DevtoolsState

    // Assert
    expect(body.events).toHaveLength(1)
  })

  it('refuses a maxEvents outside 1 to 500 with INVALID_OPTIONS', () => {
    // Arrange
    const bad = [0, 501, 1.5]

    // Act & Assert
    for (const maxEvents of bad) {
      let caught: unknown
      try {
        devtools({ maxEvents })
      } catch (error) {
        caught = error
      }
      expect(isAuthwardError(caught) && caught.code).toBe('INVALID_OPTIONS')
      expect((caught as Error).message).toContain('maxEvents')
    }
  })

  it('strips event detail and redacts actor IP and userAgent when actorId differs from userId', async () => {
    const auth = setup()
    const cookie = await signUp(auth, 'ada')
    const context = await auth.$context
    const user = await context.store.findOne<{ id: string }>('user', [
      { field: 'email', value: 'ada@example.com' },
    ])
    const userId = user?.id ?? ''

    await emitEvent(
      { context },
      {
        type: 'admin.user-updated',
        userId,
        actorId: 'admin-99',
        ipAddress: '198.51.100.42',
        userAgent: 'AdminBrowser/1.0',
        detail: { internalReason: 'fraud-review', secretNote: 'top-secret' },
      },
    )
    await emitEvent(
      { context },
      {
        type: 'user.updated',
        userId,
        actorId: userId,
        ipAddress: '203.0.113.5',
        userAgent: 'AdaBrowser/2.0',
        detail: { privateField: 'must-not-leak' },
      },
    )

    const body = (await (await state(auth, cookie)).json()) as DevtoolsState
    const adminEvent = body.events.find((e) => e.type === 'admin.user-updated')
    const selfEvent = body.events.find((e) => e.type === 'user.updated')

    expect(adminEvent).toBeDefined()
    expect(adminEvent?.ipAddress).toBeNull()
    expect(adminEvent?.userAgent).toBeNull()
    expect(adminEvent?.detail).toBeUndefined()
    expect(selfEvent).toBeDefined()
    expect(selfEvent?.ipAddress).toBe('203.0.113.5')
    expect(selfEvent?.userAgent).toBe('AdaBrowser/2.0')
    expect(selfEvent?.detail).toBeUndefined()
    expect(JSON.stringify(body)).not.toContain('top-secret')
    expect(JSON.stringify(body)).not.toContain('must-not-leak')
  })

  it('purges buffered events on user.deleted and user.erased', async () => {
    const auth = setup()
    const cookie = await signUp(auth, 'ada')
    const context = await auth.$context
    const user = await context.store.findOne<{ id: string }>('user', [
      { field: 'email', value: 'ada@example.com' },
    ])
    const userId = user?.id ?? ''

    await emitEvent({ context }, { type: 'user.deleted', userId })
    const afterDelete = (await (await state(auth, cookie)).json()) as DevtoolsState
    expect(afterDelete.events).toEqual([])

    await emitEvent(
      { context },
      { type: 'sign-in.succeeded', userId, ipAddress: '203.0.113.1', userAgent: 'UA' },
    )
    await emitEvent({ context }, { type: 'user.erased', userId })
    const afterErase = (await (await state(auth, cookie)).json()) as DevtoolsState
    expect(afterErase.events).toEqual([])
  })

  it('warns via context.logger.warn when enabled is true in production', async () => {
    const previous = process.env.NODE_ENV
    const warnings: string[] = []
    process.env.NODE_ENV = 'production'
    try {
      const auth = setup(
        { enabled: true },
        {
          logger: {
            level: 'warn',
            log: (level, message) => {
              if (level === 'warn') warnings.push(message)
            },
          },
        },
      )
      await auth.$context
      expect(warnings.some((msg) => msg.toLowerCase().includes('production'))).toBe(true)
    } finally {
      if (previous === undefined) delete process.env.NODE_ENV
      else process.env.NODE_ENV = previous
    }
  })
})
