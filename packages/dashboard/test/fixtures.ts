import { type AuthOptions, createAuth, createScryptHasher } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
import { admin, apiKey, auditLog, organization, totpCode, twoFactor } from '@authward/plugins'
import { createDashboard } from '../src/index'
import type { DashboardOptions } from '../src/types'

export const BASE = 'http://app.test'
export const PASSWORD = 'correct horse battery'
const KEY = 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM'
const hasher = createScryptHasher({ logN: 10 })
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

type Handler = (request: Request) => Promise<Response>

/** An auth instance with every plugin the dashboard reads, plus a mounted dashboard. */
export function setup(
  options: DashboardOptions = {},
  plugins: NonNullable<AuthOptions['plugins']> = [
    admin(),
    twoFactor(),
    auditLog(),
    organization(),
    apiKey(),
  ],
  extra: Partial<AuthOptions> = {},
) {
  const auth = createAuth({
    secret: KEY,
    database: memoryAdapter(),
    baseURL: BASE,
    appName: 'Acme',
    advanced: { ipAddressHeaders: ['x-real-ip'] },
    emailAndPassword: { enabled: true, password: hasher },
    ...extra,
    plugins,
  })
  const dashboard = createDashboard(auth, { basePath: '/auth-admin', ...options })
  let address = 0

  /** Signs a person up in a fresh browser and gives them a role straight in the store. */
  async function person(name: string, role?: string) {
    address += 1
    const browser = new Browser(auth.handler, dashboard.handler, `10.0.0.${address}`)
    const email = `${name.toLowerCase().replace(/[^a-z0-9]/g, '') || 'user'}@example.com`
    const answer = await browser.api('/sign-up/email', { name, email, password: PASSWORD })
    const id = ((await answer.json()) as { user: { id: string } }).user.id
    if (role) {
      const context = await auth.$context
      await context.store.update('user', [{ field: 'id', value: id }], { role })
    }
    return { browser, email, id }
  }

  return { auth, dashboard, person }
}

/** A browser that keeps cookies and talks to both the auth routes and the dashboard. */
export class Browser {
  readonly cookies: Map<string, string> = new Map()
  constructor(
    private readonly auth: Handler,
    private readonly dashboard: Handler,
    private readonly ip: string,
  ) {}

  private headers(extra: Record<string, string> = {}): Headers {
    const headers = new Headers({ 'x-real-ip': this.ip, ...extra })
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ')
    if (cookie) headers.set('cookie', cookie)
    return headers
  }

  private keep(response: Response): Response {
    for (const header of response.headers.getSetCookie()) {
      const pair = header.slice(0, header.indexOf(';'))
      const name = pair.slice(0, pair.indexOf('='))
      const value = pair.slice(pair.indexOf('=') + 1)
      if (value === '' || /max-age=0\b/i.test(header)) this.cookies.delete(name)
      else this.cookies.set(name, value)
    }
    return response
  }

  /** POSTs JSON to an auth route. */
  async api(path: string, body: unknown): Promise<Response> {
    const headers = this.headers({ origin: BASE, 'content-type': 'application/json' })
    const request = new Request(`${BASE}/api/auth${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    })
    return this.keep(await this.auth(request))
  }

  /** GETs a dashboard page and reads its HTML. */
  async page(path = ''): Promise<{ status: number; html: string; response: Response }> {
    const response = this.keep(
      await this.dashboard(new Request(`${BASE}/auth-admin${path}`, { headers: this.headers() })),
    )
    return { status: response.status, html: await response.text(), response }
  }

  /** POSTs a form to the dashboard, as a browser would from one of its pages. */
  async form(
    path: string,
    fields: Record<string, string>,
    extra: Record<string, string> = { origin: BASE },
  ): Promise<Response> {
    const headers = this.headers({ 'content-type': 'application/x-www-form-urlencoded', ...extra })
    const request = new Request(`${BASE}/auth-admin${path}`, {
      method: 'POST',
      headers,
      body: new URLSearchParams(fields).toString(),
    })
    return this.keep(await this.dashboard(request))
  }
}

/** The hidden form token on a dashboard page. */
export function tokenIn(html: string): string {
  return /name="token" value="([^"]+)"/.exec(html)?.[1] ?? ''
}

function fromBase32(text: string): Uint8Array<ArrayBuffer> {
  let bits = ''
  for (const char of text.replace(/=+$/, '').toUpperCase())
    bits += ALPHABET.indexOf(char).toString(2).padStart(5, '0')
  const bytes = new Uint8Array(Math.floor(bits.length / 8))
  for (let index = 0; index < bytes.length; index += 1)
    bytes[index] = Number.parseInt(bits.slice(index * 8, index * 8 + 8), 2)
  return bytes
}

/**
 * Turns on authenticator two-factor and returns a code maker. A used time step is refused,
 * so the next code comes from the following step: `code(30_000)`.
 */
export async function withTotp(browser: Browser): Promise<(offsetMs?: number) => Promise<string>> {
  const enabled = await browser.api('/two-factor/enable', { password: PASSWORD })
  const { totpURI } = (await enabled.json()) as { totpURI: string }
  const key = fromBase32(new URL(totpURI).searchParams.get('secret') ?? '')
  const code = (offsetMs = 0) => totpCode(key, Date.now() + offsetMs)
  await browser.api('/two-factor/confirm', { code: await code() })
  return code
}

/** An admin who has confirmed a second factor, with the dashboard open and a form token. */
export async function openAdmin(options: DashboardOptions = {}) {
  const world = setup(options)
  const boss = await world.person('Boss', 'admin')
  const code = await withTotp(boss.browser)
  const gate = await boss.browser.page()
  await boss.browser.form('/actions/step-up', {
    token: tokenIn(gate.html),
    code: await code(30_000),
  })
  const home = await boss.browser.page()
  return { ...world, boss, code, token: tokenIn(home.html) }
}
