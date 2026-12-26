import type { AuthPlugin } from '@authward/core'
import { defaultAccessControl, defaultRoles } from '../../src/access/defaults'
import { type SsoOptions, sso } from '../../src/index'
import { organization } from '../../src/organization/plugin'
import type { OrganizationOptions } from '../../src/organization/types'
import { Browser, PASSWORD, pluginAuth } from './harness'
import { FakeIdp, type IdpUser, idpFetch } from './idp'

type Json = Record<string, unknown>

/**
 * An app with organizations and SSO, a fake identity provider and fake DNS. `setUp`
 * makes Acme with the verified domain acme.com and an `acme` connection.
 */
export function ssoAuth(
  options: SsoOptions = {},
  idps: FakeIdp[] = [new FakeIdp()],
  more: AuthPlugin[] = [],
  organizationOptions: OrganizationOptions = {},
) {
  const txt = new Map<string, string[]>()
  const { auth, events } = pluginAuth(
    [
      organization({
        roles: { ...defaultRoles, billing: defaultAccessControl.newRole({}) },
        ...organizationOptions,
      }),
      sso({
        resolveTxt: async (name) => txt.get(name) ?? [],
        resolveHost: async () => ['93.184.215.14'],
        ...options,
      }),
      ...(more as []),
    ],
    { advanced: { fetch: idpFetch(...idps), ipAddressHeaders: ['x-real-ip'] } },
  )
  const [idp] = idps as [FakeIdp]

  /** Signs a person up with a password, verified unless told otherwise. */
  async function person(email: string, { verified = true } = {}) {
    const browser = new Browser(auth)
    const up = await browser.json<{ user: { id: string } }>('/sign-up/email', {
      body: { name: email.split('@')[0], email, password: PASSWORD },
    })
    if (verified)
      await (await auth.$context).store.update('user', [{ field: 'id', value: up.data.user.id }], {
        emailVerified: true,
      })
    return { browser, id: up.data.user.id }
  }

  /** Makes an organization owned by a new person. */
  async function organizationOf(name: string, ownerEmail: string) {
    const owner = await person(ownerEmail)
    const created = await owner.browser.json<{ organization: { id: string } }>(
      '/organization/create',
      { body: { name, slug: name.toLowerCase() } },
    )
    return { owner, organizationId: created.data.organization.id }
  }

  /** Claims and verifies a domain, publishing its TXT record first. */
  async function verifyDomain(organizationId: string, domain: string) {
    const claim = await auth.api.createSsoDomain({ body: { organizationId, domain } })
    txt.set(claim.record.name, [claim.record.value])
    return auth.api.verifySsoDomain({ body: { organizationId, domain } })
  }

  /** Adds a connection to a provider. */
  function connect(organizationId: string, providerId: string, using: FakeIdp = idp, extra = {}) {
    return auth.api.createSsoConnection({
      body: {
        organizationId,
        providerId,
        name: `${providerId} login`,
        issuer: using.issuer,
        clientId: using.clientId,
        clientSecret: 'idp-client-secret',
        groupsClaim: 'groups',
        roleMapping: { admins: 'admin' },
        ...extra,
      },
    })
  }

  /** Acme, its owner, its verified domain and its connection. */
  async function setUp(extra = {}) {
    const acme = await organizationOf('Acme', 'owner@acme.com')
    await verifyDomain(acme.organizationId, 'acme.com')
    const connection = await connect(acme.organizationId, 'acme', idp, extra)
    return { ...acme, connection }
  }

  /** Starts SSO in a browser and comes back as `user`. Answers the callback response. */
  async function signInAs(
    user: IdpUser,
    body: Json = { email: user.email },
    browser = new Browser(auth),
    using = idp,
  ) {
    const start = await browser.json<{ url: string }>('/sign-in/sso', { body })
    if (start.status !== 200) throw new Error(`start failed: ${JSON.stringify(start.data)}`)
    const back = await browser.call(using.approve(start.data.url, user))
    return { browser, start: start.data.url, back, location: back.headers.get('location') ?? '' }
  }

  async function members(organizationId: string) {
    return (await auth.$context).store.findMany<{ userId: string; role: string }>('member', {
      where: [{ field: 'organizationId', value: organizationId }],
    })
  }

  return {
    auth,
    events,
    idp,
    txt,
    person,
    organizationOf,
    verifyDomain,
    connect,
    setUp,
    signInAs,
    members,
  }
}
