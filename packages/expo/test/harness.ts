import { type AuthOptions, createAuth, type FetchFn } from '@authward/core'
import { github } from '@authward/core/social-providers'
import { memoryAdapter } from '@authward/memory'
import { type ExpoOptions, expo } from '../src/server'

export const BASE = 'https://api.example'
export const SECRET = 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM'
export const APP_LINK = 'myapp://auth/callback'

/** A tiny GitHub: token, user and emails, with single-use codes. */
export type FakeGitHub = {
  fetch: FetchFn
  approve: (authorizationURL: string, deny?: boolean) => string
}

export function fakeGitHub(email = 'ada@example.com'): FakeGitHub {
  const codes = new Set<string>()
  const answer = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const fetch: FetchFn = async (input, init) => {
    const url = String(input)
    if (url === 'https://github.com/login/oauth/access_token') {
      const code = new URLSearchParams(init?.body as URLSearchParams | undefined).get('code') ?? ''
      if (!codes.delete(code)) return answer({ error: 'bad_verification_code' })
      return answer({ access_token: 'gho-1', token_type: 'bearer', scope: 'user:email' })
    }
    if (url === 'https://api.github.com/user') return answer({ id: 7, login: 'ada', name: 'Ada' })
    if (url === 'https://api.github.com/user/emails')
      return answer([{ email, primary: true, verified: true }])
    return answer({ message: 'Not Found' }, 404)
  }
  /** Approves at GitHub and returns the callback path, or a denial when `deny` is set. */
  const approve = (authorizationURL: string, deny = false): string => {
    const url = new URL(authorizationURL)
    const back = new URL(url.searchParams.get('redirect_uri') ?? '')
    back.searchParams.set('state', url.searchParams.get('state') ?? '')
    if (deny) back.searchParams.set('error', 'access_denied')
    else {
      codes.add('gh-code')
      back.searchParams.set('code', 'gh-code')
    }
    return back.toString()
  }
  return { fetch: fetch, approve: approve }
}

/** An auth server with GitHub, bearer sessions and the Expo plugin. */
export function expoAuth(
  options: ExpoOptions = { schemes: ['myapp'] },
  extra: Partial<AuthOptions> = {},
): { auth: ReturnType<typeof createAuth>; gh: FakeGitHub } {
  const gh = fakeGitHub()
  const auth = createAuth({
    secret: SECRET,
    database: memoryAdapter(),
    baseURL: BASE,
    trustedOrigins: ['https://app.example'],
    session: { bearer: true },
    socialProviders: [github({ clientId: 'gh-id', clientSecret: 'gh-secret' })],
    advanced: { fetch: gh.fetch, ipAddressHeaders: ['x-real-ip'] },
    ...extra,
    plugins: [...(extra.plugins ?? []), expo(options)],
  })
  return { auth: auth, gh: gh }
}

type Handler = { handler: (request: Request) => Promise<Response> }

/** The app side of a server: a `fetch` like React Native's, with the OS cookie jar behind it. */
export type JarFetch = { fetch: typeof fetch; jar: Map<string, string>; sent: Headers[] }

/**
 * React Native's `fetch`: it sends no Origin, and the OS cookie jar stores and adds cookies
 * by itself unless the request says `credentials: 'omit'`.
 */
export function jarFetch(auth: Handler): JarFetch {
  const jar = new Map<string, string>()
  const sent: Headers[] = []
  const send = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers)
    const omit = init?.credentials === 'omit'
    if (!omit && jar.size > 0)
      headers.set('cookie', [...jar].map(([name, value]) => `${name}=${value}`).join('; '))
    sent.push(headers)
    const response = await auth.handler(new Request(input, { ...init, headers }))
    for (const line of omit ? [] : response.headers.getSetCookie()) {
      const pair = line.slice(0, line.indexOf(';'))
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1))
    }
    return response
  }
  return { fetch: send as typeof fetch, jar, sent }
}

export type BrowserFlow = {
  browser: SystemBrowser
  start: Response
  back: Response
  finish: Response
  appLink: string
}

/** The system browser: keeps cookies and follows nothing on its own. */
export class SystemBrowser {
  readonly cookies: Map<string, string> = new Map()
  constructor(private readonly auth: Handler) {}

  async open(url: string): Promise<Response> {
    const headers = new Headers()
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ')
    if (cookie) headers.set('cookie', cookie)
    const response = await this.auth.handler(new Request(url, { headers }))
    this.keep(response)
    return response
  }

  /** Stores the cookies of an answer. */
  keep(response: Response): void {
    for (const header of response.headers.getSetCookie()) {
      const pair = header.slice(0, header.indexOf(';'))
      const name = pair.slice(0, pair.indexOf('='))
      const value = pair.slice(pair.indexOf('=') + 1)
      if (value === '' || /max-age=0\b/i.test(header)) this.cookies.delete(name)
      else this.cookies.set(name, value)
    }
  }

  has(suffix: string): boolean {
    return [...this.cookies.keys()].some((key) => key.endsWith(suffix))
  }
}

export const location = (response: Response): string => response.headers.get('location') ?? ''

/** Runs the browser part: authorize, GitHub, callback, finish. Returns the app link it ends on. */
export async function browserFlow(
  auth: Handler,
  gh: FakeGitHub,
  query: { provider?: string; callback?: string; challenge: string },
  deny = false,
): Promise<BrowserFlow> {
  const browser = new SystemBrowser(auth)
  const params = new URLSearchParams({
    provider: query.provider ?? 'github',
    callback: query.callback ?? APP_LINK,
    challenge: query.challenge,
  })
  const start = await browser.open(`${BASE}/api/auth/expo/authorize?${params}`)
  const back = await browser.open(gh.approve(location(start), deny))
  const finish = await browser.open(new URL(location(back), BASE).toString())
  return { browser, start, back, finish, appLink: location(finish) }
}

/** POSTs JSON to an auth route. */
export function post(
  auth: Handler,
  path: string,
  body: unknown,
  headers: HeadersInit = {},
): Promise<Response> {
  return auth.handler(
    new Request(`${BASE}/api/auth${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: BASE, ...headers },
      body: JSON.stringify(body),
    }),
  )
}
