import {
  type AuthEvent,
  type AuthOptions,
  createAuth,
  createScryptHasher,
  markSteppedUp,
} from '@authward/core'
import { memoryAdapter } from '@authward/memory'

export const BASE = 'http://app.test'
export const PASSWORD = 'correct horse battery'
const SECRET = 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM'
const hasher = createScryptHasher({ logN: 10 })

/** An auth instance with email and password, the given plugins and every event captured. */
export function pluginAuth<const P extends NonNullable<AuthOptions['plugins']>>(
  plugins: P,
  extra: Omit<Partial<AuthOptions>, 'plugins'> = {},
) {
  const events: AuthEvent[] = []
  const auth = createAuth({
    secret: SECRET,
    database: memoryAdapter(),
    baseURL: BASE,
    onEvent: (event) => void events.push(event),
    advanced: { ipAddressHeaders: ['x-real-ip'] },
    ...extra,
    plugins,
    emailAndPassword: {
      enabled: true,
      password: hasher,
      // Tests sign in straight after sign-up unless they turn verification on.
      requireEmailVerification: false,
      ...extra.emailAndPassword,
    },
  })
  return { auth, events }
}

type Handler = { handler: (request: Request) => Promise<Response> }

/** A browser: keeps cookies between requests and sends the same headers each time. */
export class Browser {
  readonly cookies: Map<string, string> = new Map()
  constructor(
    private readonly auth: Handler,
    readonly headers: Record<string, string> = {},
  ) {}

  /** Sends a request. A body makes it a POST with JSON; `post` without a body also works. */
  async call(path: string, init: { body?: unknown; post?: boolean } = {}): Promise<Response> {
    const headers = new Headers(this.headers)
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ')
    if (cookie) headers.set('cookie', cookie)
    const post = init.post === true || init.body !== undefined
    if (post) headers.set('origin', BASE)
    if (init.body !== undefined) headers.set('content-type', 'application/json')
    const response = await this.auth.handler(
      new Request(`${BASE}/api/auth${path}`, {
        method: post ? 'POST' : 'GET',
        headers,
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      }),
    )
    for (const header of response.headers.getSetCookie()) this.store(header)
    return response
  }

  /** Calls and reads the JSON answer. */
  async json<T = Record<string, unknown>>(path: string, init?: { body?: unknown; post?: boolean }) {
    const response = await this.call(path, init)
    return { status: response.status, data: (await response.json()) as T }
  }

  has(name: string): boolean {
    return [...this.cookies.keys()].some((key) => key.endsWith(name))
  }

  private store(header: string): void {
    const pair = header.slice(0, header.indexOf(';'))
    const name = pair.slice(0, pair.indexOf('='))
    const value = pair.slice(pair.indexOf('=') + 1)
    if (value === '' || /max-age=0\b/i.test(header)) this.cookies.delete(name)
    else this.cookies.set(name, value)
  }
}

/** Signs up Ada in a browser and returns it signed in. */
export async function signedUp(auth: Handler, headers: Record<string, string> = {}) {
  const browser = new Browser(auth, headers)
  await browser.call('/sign-up/email', {
    body: { name: 'Ada', email: 'ada@example.com', password: PASSWORD },
  })
  return browser
}

/** Signs in with Ada's password in a fresh or given browser. */
export function signIn(browser: Browser, password = PASSWORD) {
  return browser.json<{ challenge?: string; methods?: string[]; session?: unknown }>(
    '/sign-in/email',
    { body: { email: 'ada@example.com', password } },
  )
}

/** Put a verified second-factor proof on the current fixture session. */
export async function proveSession(
  auth: Pick<ReturnType<typeof createAuth>, '$context'>,
  browser: Browser,
): Promise<void> {
  const { data } = await browser.json<{ session: { id: string } }>('/get-session')
  await markSteppedUp({ context: await auth.$context }, data.session.id)
}
