import { type SsoSetupOptions, scim, ssoSetup } from '../../src/index'
import { BASE, Browser } from './harness'
import type { FakeIdp } from './idp'
import { ssoAuth } from './sso'

type Json = Record<string, unknown>

/**
 * An app with organizations, SSO, SCIM and the setup portal. `setUp` makes Acme, its owner
 * and a setup link; `portal` talks to the portal as the IT team does, with the link.
 */
export function setupPortalAuth(options: SsoSetupOptions = {}, idps?: FakeIdp[]) {
  const base = ssoAuth({}, idps, [scim(), ssoSetup(options)])
  const { auth } = base

  /** Makes a setup link as a signed-in admin. */
  async function linkFor(admin: Browser, organizationId: string) {
    return admin.json<{ token: string; url: string | null; link: { id: string } }>(
      '/sso-setup/links',
      { body: { organizationId } },
    )
  }

  /** Calls a portal route with a link, the way the setup page does. */
  async function portal(token: string, path: string, body?: unknown) {
    const browser = new Browser(auth, { authorization: `Bearer ${token}` })
    const response = await browser.call(`/sso-setup/portal${path}`, {
      ...(body === undefined ? {} : { body }),
      post: body !== undefined || path === '/finish',
    })
    const text = await response.text()
    return { status: response.status, headers: response.headers, data: JSON.parse(text) as Json }
  }

  /** Sends a SCIM request with a bearer token. */
  async function scimCall(token: string, path = '/Users') {
    const response = await auth.handler(
      new Request(`${BASE}/api/auth/scim/v2${path}`, {
        headers: { authorization: `Bearer ${token}` },
      }),
    )
    return response.status
  }

  /** Adds a signed-up person to an organization with a role. */
  async function member(organizationId: string, email: string, role: string) {
    const added = await base.person(email)
    const context = await auth.$context
    await context.store.create('member', {
      organizationId,
      userId: added.id,
      role,
      createdAt: context.now(),
    })
    return added
  }

  /** Acme with its owner and one live setup link. */
  async function setUp() {
    const acme = await base.organizationOf('Acme', 'owner@acme.com')
    const made = await linkFor(acme.owner.browser, acme.organizationId)
    if (made.status !== 200) throw new Error(`link failed: ${JSON.stringify(made.data)}`)
    return { ...acme, token: made.data.token, linkId: made.data.link.id, url: made.data.url }
  }

  /** Claims and verifies acme.com through the portal. */
  async function portalDomain(token: string, domain = 'acme.com') {
    const claim = await portal(token, '/domains', { domain })
    const record = claim.data.record as { name: string; value: string }
    base.txt.set(record.name, [record.value])
    return portal(token, '/domains/verify', { domain })
  }

  /** A connection body for the fake identity provider. */
  function connectionBody(extra: Json = {}): Json {
    return {
      providerId: 'acme',
      name: 'Acme Okta',
      issuer: base.idp.issuer,
      clientId: base.idp.clientId,
      clientSecret: 'idp-client-secret',
      ...extra,
    }
  }

  return { ...base, member, linkFor, portal, scimCall, setUp, portalDomain, connectionBody }
}
