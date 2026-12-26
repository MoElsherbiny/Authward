import { createAuth, type FetchFn } from '@authward/core'
import { github } from '@authward/core/social-providers'
import { expo } from '@authward/expo/server'
import { memoryAdapter } from '@authward/memory'

export const BASE = 'https://api.example'
const SECRET = 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM'

type Handler = { handler: (request: Request) => Promise<Response> }

/** A tiny GitHub that approves every sign-in with a single-use code. */
function fakeGitHub(): { fetch: FetchFn; approve: (url: string) => string } {
  const codes = new Set<string>()
  const answer = (body: unknown): Response =>
    new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
  const fetch: FetchFn = async (input, init) => {
    const url = String(input)
    if (url === 'https://github.com/login/oauth/access_token') {
      const code = new URLSearchParams(init?.body as URLSearchParams | undefined).get('code') ?? ''
      return codes.delete(code)
        ? answer({ access_token: 'gho-1', token_type: 'bearer' })
        : answer({})
    }
    if (url === 'https://api.github.com/user') return answer({ id: 7, login: 'ada', name: 'Ada' })
    return answer([{ email: 'ada@example.com', primary: true, verified: true }])
  }
  const approve = (authorizationURL: string): string => {
    const url = new URL(authorizationURL)
    const back = new URL(url.searchParams.get('redirect_uri') ?? '')
    back.searchParams.set('state', url.searchParams.get('state') ?? '')
    codes.add('gh-code')
    back.searchParams.set('code', 'gh-code')
    return back.toString()
  }
  return { fetch, approve }
}

/** A server with GitHub, bearer sessions and the native-app plugin with loopback links on. */
export function desktopAuth(): { auth: Handler; walk: (url: string) => Promise<string> } {
  const gh = fakeGitHub()
  const auth = createAuth({
    secret: SECRET,
    database: memoryAdapter(),
    baseURL: BASE,
    session: { bearer: true },
    socialProviders: [github({ clientId: 'gh-id', clientSecret: 'gh-secret' })],
    advanced: { fetch: gh.fetch, ipAddressHeaders: ['x-real-ip'] },
    plugins: [expo({ schemes: ['myapp'], loopback: true })],
  })
  /** The user's browser: keeps cookies, walks authorize → GitHub → finish, returns the app link. */
  const walk = async (start: string): Promise<string> => {
    const jar = new Map<string, string>()
    const open = async (url: string): Promise<string> => {
      const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ')
      const response = await auth.handler(new Request(url, { headers: cookie ? { cookie } : {} }))
      for (const header of response.headers.getSetCookie()) {
        const pair = header.slice(0, header.indexOf(';'))
        jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1))
      }
      return new URL(response.headers.get('location') ?? '', BASE).toString()
    }
    const first = await open(start)
    // A refused start goes straight back to the app link, with no provider in between.
    return first.startsWith('https://github.com/') ? open(await open(gh.approve(first))) : first
  }
  return { auth, walk }
}
