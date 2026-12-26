import { type Adapter, addSessionCookies, createAuth, readSession } from '@authward/core'
import { memoryAdapter } from '@authward/memory'

/** What each runtime's entry passes in: its port and, ideally, a fixed secret. */
export interface AppSettings {
  readonly port: number
  readonly secret: string | undefined
  /** Where accounts are kept. Without one they live in memory, until the next restart. */
  readonly database?: Adapter
}

function randomSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replace(
    /[+/=]/g,
    (c) => ({ '+': '-', '/': '_', '=': '' })[c] ?? '',
  )
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

const html = (body: string): Response =>
  new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } })

/**
 * The whole app as one web-standard fetch function, with no Node, Bun or Deno APIs, so the
 * same code runs on all three and on edge platforms.
 */
export function createApp(settings: AppSettings): (request: Request) => Promise<Response> {
  const auth = createAuth({
    // Set AUTH_SECRET in a real app. A random one means sessions end on restart.
    secret: settings.secret ?? randomSecret(),
    baseURL: `http://localhost:${settings.port}`,
    database: settings.database ?? memoryAdapter(),
    emailAndPassword: { enabled: true },
  })
  return async (request) => {
    const { pathname } = new URL(request.url)
    if (pathname.startsWith('/api/auth/')) return auth.handler(request)
    if (pathname === '/sign-in') return html('<h1>Sign in</h1>')
    if (pathname !== '/') return new Response('Not found', { status: 404 })
    const { data, cookies } = await readSession(auth, request.headers)
    const page = data
      ? html(`<h1>Hello ${escapeHtml(data.user.name)}</h1>`)
      : Response.redirect(new URL('/sign-in', request.url), 302)
    // A session in use was extended, so the browser gets its new cookie.
    return addSessionCookies(page, cookies)
  }
}
