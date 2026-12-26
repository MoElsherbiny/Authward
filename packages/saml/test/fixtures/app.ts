import { type AuthEvent, type AuthPlugin, createAuth, createScryptHasher } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
import { organization, sso } from '@authward/plugins'
import { type SamlOptions, saml } from '../../src/index'
import { FakeSamlIdp, type ResponseInput, requestIdOf } from './idp'

export const BASE = 'http://app.test'
const PASSWORD = 'correct horse battery'
const hasher = createScryptHasher({ logN: 10 })
type Json = Record<string, unknown>
type Handler = { handler: (request: Request) => Promise<Response> }

/** A browser that keeps cookies. Form posts come from the identity provider's site. */
export class Browser {
  readonly cookies: Map<string, string> = new Map()
  constructor(private readonly auth: Handler) {}

  async call(path: string, init: { json?: unknown; form?: Json } = {}): Promise<Response> {
    const headers = new Headers()
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ')
    if (cookie) headers.set('cookie', cookie)
    let body: string | undefined
    if (init.json !== undefined) {
      headers.set('origin', BASE)
      headers.set('content-type', 'application/json')
      body = JSON.stringify(init.json)
    } else if (init.form !== undefined) {
      headers.set('origin', 'https://idp.test')
      headers.set('content-type', 'application/x-www-form-urlencoded')
      body = new URLSearchParams(init.form as Record<string, string>).toString()
    }
    const url = path.startsWith('http') ? path : `${BASE}/api/auth${path}`
    const response = await this.auth.handler(
      new Request(url, body === undefined ? { headers } : { method: 'POST', headers, body }),
    )
    for (const header of response.headers.getSetCookie()) this.store(header)
    return response
  }

  async json<T = Json>(path: string, json: unknown) {
    const response = await this.call(path, { json })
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

/** An app with organizations, SSO domains, SAML and a fake identity provider. */
export async function samlApp(options: SamlOptions = {}, more: AuthPlugin[] = []) {
  const idp = await FakeSamlIdp.create()
  const txt = new Map<string, string[]>()
  const events: AuthEvent[] = []
  const auth = createAuth({
    secret: 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM',
    database: memoryAdapter(),
    baseURL: BASE,
    onEvent: (event) => void events.push(event),
    advanced: { ipAddressHeaders: ['x-real-ip'] },
    emailAndPassword: { enabled: true, password: hasher },
    plugins: [
      organization(),
      sso({ resolveTxt: async (name) => txt.get(name) ?? [] }),
      saml({ assignableRoles: ['member', 'admin'], ...options }),
      ...(more as []),
    ],
  })
  const acs = `${BASE}/api/auth/saml/acs/acme`
  const audience = `${BASE}/api/auth/saml/metadata/acme`

  async function organizationOf(name: string, ownerEmail: string) {
    const owner = new Browser(auth)
    await owner.json('/sign-up/email', { name: 'Owner', email: ownerEmail, password: PASSWORD })
    const created = await owner.json<{ organization: { id: string } }>('/organization/create', {
      name,
      slug: name.toLowerCase(),
    })
    return created.data.organization.id
  }

  async function verifyDomain(organizationId: string, domain: string) {
    const claim = await auth.api.createSsoDomain({ body: { organizationId, domain } })
    txt.set(claim.record.name, [claim.record.value])
    await auth.api.verifySsoDomain({ body: { organizationId, domain } })
  }

  function connect(organizationId: string, extra: Json = {}) {
    return auth.api.createSamlConnection({
      body: {
        organizationId,
        providerId: 'acme',
        name: 'Acme Okta',
        idpEntityId: idp.entityId,
        idpSsoUrl: idp.ssoUrl,
        idpCertificates: [idp.key.cert],
        attributeMapping: { groups: 'groups', name: 'displayName' },
        roleMapping: { admins: 'admin' },
        ...extra,
      },
    })
  }

  /** Acme with the verified domain acme.com and an `acme` SAML connection. */
  async function setUp(extra: Json = {}) {
    const organizationId = await organizationOf('Acme', 'owner@acme.com')
    await verifyDomain(organizationId, 'acme.com')
    const connection = await connect(organizationId, extra)
    return { organizationId, connection }
  }

  /** Starts sign-in in a browser. */
  async function start(browser = new Browser(auth), body: Json = { email: 'ada@acme.com' }) {
    const started = await browser.json<{ url: string }>('/sign-in/saml', body)
    const { url } = started.data
    const relay = url ? (new URL(url).searchParams.get('RelayState') ?? '') : ''
    return { browser, status: started.status, url, relay, requestId: url ? requestIdOf(url) : '' }
  }

  /** Posts a response to the ACS, follows to the completion and answers where it lands. */
  async function post(browser: Browser, SAMLResponse: string, RelayState?: string) {
    const form: Json = { SAMLResponse }
    if (RelayState !== undefined) form.RelayState = RelayState
    const acsAnswer = await browser.call('/saml/acs/acme', { form })
    const next = acsAnswer.headers.get('location') ?? ''
    if (acsAnswer.status !== 303 || !next.includes('/saml/complete/')) return { acsAnswer, next }
    const done = await browser.call(next)
    return { acsAnswer, next, done, location: done.headers.get('location') ?? '' }
  }

  /** A full SP-initiated sign-in, with response tweaks. */
  async function signIn(tweak: Partial<ResponseInput> = {}, body?: Json) {
    const begun = await start(undefined, body)
    const SAMLResponse = idp.response({ acs, audience, inResponseTo: begun.requestId, ...tweak })
    return { ...begun, ...(await post(begun.browser, SAMLResponse, begun.relay)) }
  }

  async function sessionOf(browser: Browser) {
    const response = await browser.call('/get-session')
    return (await response.json()) as { user: { email: string; id: string } } | null
  }

  const context = () => auth.$context
  return {
    auth,
    events,
    idp,
    acs,
    audience,
    txt,
    organizationOf,
    verifyDomain,
    connect,
    setUp,
    start,
    post,
    signIn,
    sessionOf,
    context,
  }
}
