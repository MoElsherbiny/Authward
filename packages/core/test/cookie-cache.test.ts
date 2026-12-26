import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAuth } from '../src/create-auth'
import { fakeAdapter, TEST_SECRET } from './fixtures/fake-adapter'
import { setCookies, signedInUser } from './fixtures/session-helpers'

const BASE = 'http://app.test'
const CACHE = 'authward.session_data'

async function setup() {
  const auth = createAuth({
    secret: TEST_SECRET,
    database: fakeAdapter(),
    baseURL: BASE,
    session: { cookieCache: { enabled: true, maxAge: 60 } },
  })
  const context = await auth.$context
  return { auth, context }
}

function getSession(auth: Awaited<ReturnType<typeof setup>>['auth'], cookie: string) {
  return auth.handler(new Request(`${BASE}/api/auth/get-session`, { headers: { cookie } }))
}

/** Signs a user in, reads the session once to get a cache cookie, then revokes the session. */
async function revokedWithCache(email = 'ada@example.com') {
  const made = await setup()
  const signedIn = await signedInUser(made.context, email)
  const first = await getSession(made.auth, signedIn.cookie)
  const cache = setCookies(first).get(CACHE)?.split(';')[0] ?? ''
  if (!cache) throw new Error('no cache cookie was set')
  await made.context.sessions.revoke(signedIn.session)
  return { ...made, ...signedIn, cache }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('the session cookie cache', () => {
  it('ignores a cache cookie whose signature was changed', async () => {
    // Arrange
    const { auth, cookie, cache } = await revokedWithCache()
    const [name, value = ''] = cache.split('=')
    const forged = `${name}=${value.slice(0, -2)}${value.endsWith('AA') ? 'BB' : 'AA'}`

    // Act
    const response = await getSession(auth, `${cookie}; ${forged}`)

    // Assert: the database is asked instead, and the session is gone.
    expect(await response.json()).toBeNull()
  })

  it("ignores a cache cookie made for another user's session", async () => {
    // Arrange
    const ada = await revokedWithCache()
    const grace = await signedInUser(ada.context, 'grace@example.com')
    const graceCache =
      setCookies(await getSession(ada.auth, grace.cookie))
        .get(CACHE)
        ?.split(';')[0] ?? ''

    // Act: Ada's revoked token with Grace's valid cache.
    const response = await getSession(ada.auth, `${ada.cookie}; ${graceCache}`)

    // Assert
    expect(graceCache).toContain(`${CACHE}=`)
    expect(await response.json()).toBeNull()
  })

  it('stops trusting the cache once it expires', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const { auth, cookie, cache } = await revokedWithCache()

    // Act
    vi.setSystemTime(Date.now() + 61_000)
    const response = await getSession(auth, `${cookie}; ${cache}`)

    // Assert
    expect(await response.json()).toBeNull()
  })

  it('skips the cache when the session is too large for a cookie', async () => {
    // Arrange
    const { auth, context } = await setup()
    const { cookie, user } = await signedInUser(context)
    await context.store.update('user', [{ field: 'id', value: user.id }], {
      name: 'A'.repeat(4000),
    })

    // Act
    const response = await getSession(auth, cookie)

    // Assert
    expect(response.status).toBe(200)
    expect(setCookies(response).has(CACHE)).toBe(false)
  })
})
