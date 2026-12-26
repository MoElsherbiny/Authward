import { describe, expect, it, vi } from 'vitest'
import { createAuth } from '../src/create-auth'
import type { AuthOptions } from '../src/options/types'
import {
  confirmLink,
  emailAuth,
  PASSWORD,
  request,
  signUp,
  testHasher,
} from './fixtures/email-auth'
import { fakeAdapter, TEST_SECRET } from './fixtures/fake-adapter'

/** Signs up at `origin` with no `baseURL`, and returns the instance and its cookie. */
async function signUpAt(origin: string, extra: Partial<AuthOptions> = {}) {
  const auth = createAuth({
    secret: TEST_SECRET,
    database: fakeAdapter(),
    emailAndPassword: { enabled: true, password: testHasher },
    ...extra,
  })
  const response = await auth.handler(
    new Request(`${origin}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Ada', email: 'ada@b.co', password: PASSWORD }),
    }),
  )
  const header = response.headers.getSetCookie()[0] ?? ''
  return { auth, header, cookie: header.split(';')[0] ?? '' }
}

describe('server calls without baseURL', () => {
  it('find the session a sign-in on http://localhost made', async () => {
    // Arrange
    const { auth, cookie } = await signUpAt('http://localhost:3000')

    // Act
    const bare = await auth.api.getSession({ headers: { cookie } })
    const hosted = await auth.api.getSession({ headers: { cookie, host: 'localhost:3000' } })

    // Assert
    expect(bare?.user.email).toBe('ada@b.co')
    expect(hosted?.user.email).toBe('ada@b.co')
  })

  it('ignore the unsecured cookie on any other host', async () => {
    // Arrange
    const { auth, cookie } = await signUpAt('http://localhost:3000')

    // Act
    const session = await auth.api.getSession({ headers: { cookie, host: 'app.example.com' } })

    // Assert
    expect(session).toBeNull()
  })
})

describe('advanced.cookies', () => {
  it('sets SameSite=None and Partitioned over https, and stays Lax over http', async () => {
    // Arrange
    const advanced = { cookies: { sameSite: 'none', partitioned: true } } as const

    // Act
    const secure = await signUpAt('https://api.example.com', { advanced })
    const plain = await signUpAt('http://localhost:3000', { advanced })

    // Assert
    expect(secure.header).toContain('SameSite=None; Partitioned')
    expect(plain.header).toContain('SameSite=Lax')
    expect(plain.header).not.toContain('Partitioned')
  })

  it('refuses SameSite=None without secure cookies', () => {
    // Act
    const make = () =>
      emailAuth({ advanced: { useSecureCookies: false, cookies: { sameSite: 'none' } } })

    // Assert
    expect(make).toThrow('advanced.cookies')
  })
})

describe('crossSubDomainCookies', () => {
  it('reads the domain from AUTH_URL when baseURL is not set', () => {
    // Arrange
    vi.stubEnv('AUTH_URL', 'https://app.example.com')

    // Act
    const make = () =>
      createAuth({
        secret: TEST_SECRET,
        database: fakeAdapter(),
        advanced: { crossSubDomainCookies: { enabled: true } },
      })

    // Assert
    try {
      expect(make).not.toThrow()
    } finally {
      vi.unstubAllEnvs()
    }
  })
})

describe('the cookie cache after a change', () => {
  /** Keeps cookies between calls, as a browser does. */
  function browser(auth: ReturnType<typeof emailAuth>['auth'], first: string) {
    const jar = new Map([first.split('=') as [string, string]])
    return async (req: Request) => {
      const headers = new Headers(req.headers)
      headers.set('cookie', [...jar].map(([name, value]) => `${name}=${value}`).join('; '))
      const response = await auth.handler(new Request(req, { headers }))
      for (const line of response.headers.getSetCookie()) {
        const [name = '', value = ''] = line.slice(0, line.indexOf(';')).split('=')
        if (value) jar.set(name, value)
        else jar.delete(name)
      }
      return response
    }
  }

  it.each([
    ['change-email', undefined, 'new@b.co', false],
    ['verify-email', 'ada@example.com', 'ada@example.com', true],
  ] as const)('shows the new values straight after %s', async (_path, verify, email, verified) => {
    // Arrange
    const { auth, outbox } = emailAuth({
      session: { cookieCache: { enabled: true, maxAge: 3600 } },
      ...(verify ? {} : { emailVerification: { sendVerificationEmail: undefined } }),
    })
    const go = browser(auth, (await signUp(auth)).cookie)
    await go(request('/get-session'))

    // Act
    if (verify) {
      await go(request('/send-verification-email', { body: { email: verify } }))
      await go(confirmLink(outbox.verification.at(-1)?.url))
    } else await go(request('/change-email', { body: { newEmail: email } }))
    const me = await (await go(request('/get-session'))).json()

    // Assert
    expect(me.user).toMatchObject({ email, emailVerified: verified })
  })
})

describe('GET /ready', () => {
  it('works when the session table has a custom name', async () => {
    // Arrange
    const adapter = fakeAdapter()
    const findMany = adapter.findMany.bind(adapter)
    adapter.findMany = (args) => {
      if (args.model === 'session') throw new Error('Unknown table "session"')
      return findMany(args)
    }
    const auth = createAuth({
      secret: TEST_SECRET,
      database: adapter,
      models: { session: { modelName: 'user_sessions' } },
    })

    // Act
    const response = await auth.handler(new Request('http://localhost/api/auth/ready'))

    // Assert
    expect(response.status).toBe(200)
  })
})
