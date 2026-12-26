import {
  type AuthContext,
  normalizeEmail,
  parseSetCookie,
  type Session,
  setSessionCookie,
  type User,
} from '@authward/core'

/** What {@link TestHelpers.createUser} takes. Leave anything out to get a sensible value. */
export interface NewUser {
  readonly email?: string
  readonly name?: string
  /** Gives the user a password, so a test can use the sign-in form. */
  readonly password?: string
  /** Default true, so the user can do everything at once. */
  readonly emailVerified?: boolean
  /** Fields from plugins and `user.additionalFields`, such as `role`. */
  readonly [field: string]: unknown
}

/** A cookie in the shape `browserContext.addCookies` of Playwright takes. */
export interface BrowserCookie {
  readonly name: string
  readonly value: string
  readonly domain: string
  readonly path: string
  /** Seconds since 1970. */
  readonly expires: number
  readonly httpOnly: boolean
  readonly secure: boolean
  readonly sameSite: 'Lax' | 'None' | 'Strict'
}

/** A signed-in user, with what a request needs to act as them. */
export interface SignedIn {
  readonly user: User & Record<string, unknown>
  readonly session: Session
  /** The `cookie` header, as `name=value`. */
  readonly cookie: string
  /** Headers with the cookie, and your app's origin so writes pass the CSRF check. */
  readonly headers: Headers
  /** For Playwright: `await context.addCookies(signedIn.cookies)`. */
  readonly cookies: readonly BrowserCookie[]
}

/** Makes users and sessions straight in the database, without going through the forms. */
export interface TestHelpers {
  createUser(user?: NewUser): Promise<User & Record<string, unknown>>
  /**
   * Signs a user in and skips every check, such as two-factor. Pass a user, their id, or the
   * fields of a new one.
   */
  signInAs(user?: NewUser | { readonly id: string } | string): Promise<SignedIn>
}

interface AuthLike {
  readonly $context: Promise<AuthContext>
}

const sameSites = { lax: 'Lax', none: 'None', strict: 'Strict' } as const

/** Extracts the `name=value` pair from a `Set-Cookie` header, even with no attributes. */
export function cookiePair(line: string): string {
  const end = line.indexOf(';')
  return end === -1 ? line : line.slice(0, end)
}

function browserCookie(line: string, origin: string, expires: Date): BrowserCookie {
  const parsed = parseSetCookie(line)
  if (!parsed) throw new TypeError('The session cookie could not be read.')
  const attributes = parsed.options
  const pair = cookiePair(line)
  return {
    name: parsed.name,
    // As it is on the wire. Playwright sends it back unchanged.
    value: pair.slice(pair.indexOf('=') + 1),
    domain: attributes.domain ?? new URL(origin).hostname,
    path: attributes.path ?? '/',
    expires: Math.floor(expires.getTime() / 1000),
    httpOnly: attributes.httpOnly === true,
    secure: attributes.secure === true,
    sameSite: sameSites[attributes.sameSite ?? 'lax'],
  }
}

/**
 * Test helpers for an auth instance you already have, such as your app's own. Point it at a
 * test database: the helpers write to it.
 * @example
 * const { signInAs } = testHelpers(auth)
 * const { headers } = await signInAs({ email: 'ada@example.com', role: 'admin' })
 * const response = await app.request('/admin', { headers })
 */
export function testHelpers(auth: AuthLike): TestHelpers {
  let count = 0

  const createUser: TestHelpers['createUser'] = async (input = {}) => {
    const context = await auth.$context
    const { password, ...fields } = input
    const normalized =
      typeof fields.email === 'string' ? { ...fields, email: normalizeEmail(fields.email) } : fields
    count += 1
    const user = await context.store.create<User & Record<string, unknown>>('user', {
      name: `Test user ${count}`,
      email: `user-${count}-${crypto.randomUUID().slice(0, 8)}@example.com`,
      emailVerified: true,
      image: null,
      ...normalized,
    })
    if (!user) throw new TypeError('A database hook refused the test user.')
    if (password !== undefined)
      await context.store.create('account', {
        userId: user.id,
        providerId: 'credential',
        accountId: user.id,
        passwordHash: await context.resolved.emailAndPassword.hasher.hash(password),
        passwordHistory: null,
      })
    return user
  }

  const findUser = async (id: string): Promise<User & Record<string, unknown>> => {
    const { store } = await auth.$context
    const user = await store.findOne<User & Record<string, unknown>>('user', [
      { field: 'id', value: id },
    ])
    if (!user) throw new TypeError(`There is no user with the id "${id}".`)
    return user
  }

  return {
    createUser,
    async signInAs(who = {}) {
      const context = await auth.$context
      const id = typeof who === 'string' ? who : who.id
      const user = typeof id === 'string' ? await findUser(id) : await createUser(who as NewUser)
      const meta = { ipAddress: null, userAgent: 'authward-test' }
      const { session, token } = await context.sessions.create(user.id, meta)
      const origin = new URL(context.resolved.baseURL ?? 'http://localhost:3000').origin
      const lines: string[] = []
      await setSessionCookie(
        {
          context,
          headers: new Headers(),
          request: new Request(origin),
          setHeader: (name, value) => {
            if (name === 'set-cookie') lines.push(value)
          },
        },
        token,
        session.expiresAt,
      )
      const cookies = lines.map((line) => browserCookie(line, origin, session.expiresAt))
      const cookie = lines.map(cookiePair).join('; ')
      return { user, session, cookie, cookies, headers: new Headers({ cookie, origin }) }
    },
  }
}
