import type { AuthPlugin } from '@authward/core'
import { type OrganizationOptions, type ScimOptions, scim } from '../../src/index'
import { BASE, Browser, PASSWORD } from './harness'
import { ssoAuth } from './sso'

type Json = Record<string, unknown>

export const USER_URN = 'urn:ietf:params:scim:schemas:core:2.0:User'
export const PATCH_URN = 'urn:ietf:params:scim:api:messages:2.0:PatchOp'

/**
 * An app with organizations, SSO and SCIM. `setUp` makes Acme with the verified domain
 * acme.com and a SCIM token; `call` talks to `/scim/v2` as the identity provider does.
 */
export function scimAuth(
  options: ScimOptions = {},
  organizationOptions: OrganizationOptions = {},
  more: AuthPlugin[] = [],
) {
  const base = ssoAuth({}, undefined, [...more, scim(options)], organizationOptions)
  const { auth } = base
  /** The SCIM server calls. The SSO fixture's type doesn't list them, so they are named here. */
  const api = auth.api as unknown as {
    createScimToken: (input: { body: { organizationId: string; name: string } }) => Promise<{
      token: string
      scimToken: { id: string; organizationId: string; start: string; expiresAt: Date }
    }>
    listScimTokens: (input: {
      query: { organizationId: string }
    }) => Promise<{ id: string; name: string; lastUsedAt: Date | null }[]>
    deleteScimToken: (input: {
      body: { organizationId: string; id: string }
    }) => Promise<{ status: boolean }>
  }

  async function tokenFor(organizationId: string, name = 'Okta') {
    return api.createScimToken({ body: { organizationId, name } })
  }

  /** Sends a request to a SCIM route with the given bearer token. */
  async function call(token: string, path: string, method = 'GET', body?: unknown) {
    const headers = new Headers({ authorization: `Bearer ${token}` })
    if (body !== undefined) headers.set('content-type', 'application/scim+json')
    const response = await auth.handler(
      new Request(`${BASE}/api/auth/scim/v2${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
    const text = await response.text()
    return {
      status: response.status,
      headers: response.headers,
      data: (text ? JSON.parse(text) : null) as Json,
    }
  }

  async function setUp(options: { domain?: boolean } = {}) {
    const acme = await base.organizationOf('Acme', 'owner@acme.com')
    if (options.domain !== false) await base.verifyDomain(acme.organizationId, 'acme.com')
    const made = await tokenFor(acme.organizationId)
    return { ...acme, token: made.token, tokenId: made.scimToken.id }
  }

  /** A SCIM user body the way Okta sends one. */
  function oktaUser(email: string, extra: Json = {}): Json {
    const title = (word = '') => word.charAt(0).toUpperCase() + word.slice(1)
    const [given, family] = (email.split('@')[0] ?? '').split('.').map(title)
    return {
      schemas: [USER_URN],
      userName: email,
      externalId: `okta-${email}`,
      name: { givenName: given, familyName: family },
      emails: [{ value: email, type: 'work', primary: true }],
      active: true,
      ...extra,
    }
  }

  /** Signs a person in with their password. */
  async function passwordSignIn(email: string) {
    const browser = new Browser(auth)
    return browser.json('/sign-in/email', { body: { email, password: PASSWORD } })
  }

  async function sessionsOf(userId: string) {
    return (await auth.$context).store.findMany('session', {
      where: [{ field: 'userId', value: userId }],
    })
  }

  return { ...base, api, tokenFor, call, setUp, oktaUser, passwordSignIn, sessionsOf }
}
