import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { admin } from '../src/admin/plugin'
import { apiKey } from '../src/api-key/plugin'
import { magicLink } from '../src/magic-link/plugin'
import { organization } from '../src/organization/plugin'
import { privacy } from '../src/privacy/plugin'
import { scim } from '../src/scim/plugin'
import { defaultResolveHost, isPrivateAddress } from '../src/shared/public-address'
import { sso } from '../src/sso/plugin'
import { DiscoveryCache } from '../src/sso/provider'
import { ssoSetup } from '../src/sso-setup/plugin'
import { twoFactor } from '../src/two-factor/plugin'
import { webhooks } from '../src/webhooks/plugin'
import { Browser, PASSWORD, pluginAuth, proveSession, signedUp, signIn } from './fixtures/harness'
import { scimAuth } from './fixtures/scim'
import { setupPortalAuth } from './fixtures/setup-portal'
import { codeFor, enableTotp } from './fixtures/two-factor'
import { webhookAuth } from './fixtures/webhooks'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-22T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('F-10, F-12, F-14, F-15, F-16, F-18 & P1-7', () => {
  it('adds frame-ancestors none to magic-link approval page CSP', async () => {
    const sent: string[] = []
    const { auth } = pluginAuth([magicLink({ sendMagicLink: (d) => void sent.push(d.url) })])
    await new Browser(auth).json('/sign-in/magic-link', { body: { email: 'ada@example.com' } })
    const other = new Browser(auth)
    const path = (sent[0] ?? '').replace('http://app.test/api/auth', '')
    const page = await other.call(path)
    expect(page.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
  })

  it('rejects special-use IPv6 ranges and non-public SSO authorization endpoints', async () => {
    for (const ip of ['2002:0a00:0001::1', '::ffff:0:10.0.0.1', '100::1', 'fec0::1']) {
      expect(isPrivateAddress(ip)).toBe(true)
    }
    const cache = new DiscoveryCache(async () => ['93.184.215.14'])
    const badFetch = async () =>
      new Response(
        JSON.stringify({
          issuer: 'https://idp.example',
          authorization_endpoint: 'http://127.0.0.1/authorize',
          token_endpoint: 'https://idp.example/token',
          jwks_uri: 'https://idp.example/jwks',
        }),
      )
    await expect(cache.get(badFetch, 'https://idp.example', Date.now())).rejects.toMatchObject({
      code: 'PROVIDER_ERROR',
    })
    expect(typeof defaultResolveHost(badFetch)).toBe('function')
  })

  it('blocks /change-email/confirm, /sso/callback/, and /saml/complete/ while impersonating', async () => {
    const { auth } = pluginAuth([
      admin(),
      organization(),
      sso({ resolveHost: async () => ['93.184.215.14'] }),
    ])
    const ada = await signedUp(auth)
    const ctx = await auth.$context
    await ctx.store.updateMany('user', [], { role: 'admin' })
    const bob = new Browser(auth)
    const bobSignUp = await bob.json<{ user: { id: string } }>('/sign-up/email', {
      body: { name: 'Bob', email: 'bob@example.com', password: PASSWORD },
    })
    await proveSession(auth, ada)
    await ada.json('/admin/impersonate-user', { body: { userId: bobSignUp.data.user.id } })
    for (const path of ['/change-email/confirm?token=x', '/sso/callback/acme?code=1']) {
      const res = await ada.json<{ code: string }>(path)
      expect(res.data.code).toBe('IMPERSONATION_FORBIDDEN')
    }
    // Also verify the before-hook matcher covers /saml/complete/ directly
    const adminPlugin = ctx.resolved.plugins.find((p) => p.id === 'admin')
    const guard = adminPlugin?.hooks?.before?.[0]
    expect(
      guard?.matcher({
        path: '/saml/complete/acme',
        method: 'GET',
        config: { method: 'GET', blockImpersonation: true },
        headers: new Headers(),
        body: undefined,
        query: undefined,
        request: undefined,
        context: ctx,
      }),
    ).toBe(true)
  })

  it('clears pending sign-in challenges on admin ban', async () => {
    const { auth } = pluginAuth([admin(), twoFactor()], { rateLimit: { enabled: false } })
    const ada = await signedUp(auth)
    const { totpURI } = await enableTotp(ada)
    const ctx = await auth.$context
    const adaUser = await ctx.store.findOne<{ id: string }>('user', [
      { field: 'email', value: 'ada@example.com' },
    ])
    const adminBrowser = new Browser(auth)
    await adminBrowser.json('/sign-up/email', {
      body: { name: 'Admin', email: 'boss@example.com', password: PASSWORD },
    })
    await ctx.store.update('user', [{ field: 'email', value: 'boss@example.com' }], {
      role: 'admin',
    })

    const loginBrowser = new Browser(auth)
    await signIn(loginBrowser)
    const beforeBan = await ctx.store.count('verification', [
      { field: 'identifier', operator: 'starts_with', value: 'sign-in-challenge:' },
    ])
    await adminBrowser.json('/admin/ban-user', { body: { userId: adaUser?.id } })
    const afterBanCount = await ctx.store.count('verification', [
      { field: 'identifier', operator: 'starts_with', value: 'sign-in-challenge:' },
    ])
    vi.advanceTimersByTime(60_000)
    const afterBan = await loginBrowser.json<{ code: string }>('/two-factor/verify', {
      body: { code: await codeFor(totpURI) },
    })
    expect(beforeBan).toBe(1)
    expect(afterBanCount).toBe(0)
    expect(afterBan.status).toBe(401)
    expect(afterBan.data.code).toBe('CHALLENGE_REQUIRED')
  })

  it('disables API keys when SCIM deactivates a user', async () => {
    const { oktaUser } = scimAuth()
    const combined = pluginAuth([
      organization(),
      sso({ resolveHost: async () => ['93.184.215.14'] }),
      scim(),
      apiKey(),
    ])
    const ctx = await combined.auth.$context
    const owner = await signedUp(combined.auth)
    const org = await owner.json<{ organization: { id: string } }>('/organization/create', {
      body: { name: 'Acme', slug: 'acme' },
    })
    const orgId = org.data.organization.id
    await ctx.store.create('ssoDomain', {
      organizationId: orgId,
      domain: 'acme.com',
      claimKey: 'acme.com',
      verificationToken: 'tok',
      verifiedAt: ctx.now(),
    })
    const scimTok = await combined.auth.api.createScimToken({
      body: { organizationId: orgId, name: 'Okta' },
    })
    const created = await combined.auth.handler(
      new Request('http://app.test/api/auth/scim/v2/Users', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${scimTok.token}`,
          'content-type': 'application/scim+json',
        },
        body: JSON.stringify(oktaUser('bob@acme.com')),
      }),
    )
    const bobId = ((await created.json()) as { id: string }).id
    const issued = await combined.auth.api.issueApiKey({
      body: { userId: bobId, name: 'bot' },
    })
    const before = await combined.auth.api.verifyApiKey({ body: { key: issued.key } })
    await combined.auth.handler(
      new Request(`http://app.test/api/auth/scim/v2/Users/${bobId}`, {
        method: 'PUT',
        headers: {
          authorization: `Bearer ${scimTok.token}`,
          'content-type': 'application/scim+json',
        },
        body: JSON.stringify(oktaUser('bob@acme.com', { active: false })),
      }),
    )
    const after = await combined.auth.api.verifyApiKey({ body: { key: issued.key } })
    expect(before.valid).toBe(true)
    expect(after.valid).toBe(false)
  })

  it('creates setup-portal SCIM token already expired in a single write and blocks editing approved connections', async () => {
    const { auth, setUp, portal, portalDomain, connectionBody } = setupPortalAuth()
    const { token } = await setUp()
    await portalDomain(token)
    const createdConn = await portal(token, '/connections', connectionBody())
    const connId = createdConn.data.id as string
    const ctx = await auth.$context
    await ctx.store.update('ssoConnection', [{ field: 'id', value: connId }], { enabled: true })
    const updateEnabled = await portal(token, '/connections/update', {
      id: connId,
      name: 'Hijack',
    })
    expect(updateEnabled.status).toBe(404)

    let insertedExpiry: Date | undefined
    const origTx = ctx.store.transaction.bind(ctx.store)
    ctx.store.transaction = ((fn) =>
      origTx(async (tx) => {
        const origCreate = tx.create.bind(tx)
        tx.create = (async (model, data) => {
          if (model === 'scimToken') insertedExpiry = data.expiresAt as Date
          return origCreate(model, data)
        }) as typeof tx.create
        return fn(tx)
      })) as typeof ctx.store.transaction
    const made = await portal(token, '/scim-tokens', { name: 'Atomic' })
    expect(made.status).toBe(200)
    expect(insertedExpiry?.getTime()).toBe(0)
  })

  it('populates $ERROR_CODES on privacy, sso, ssoSetup, scim, webhooks and keeps webhooks atomic', async () => {
    const app = webhookAuth()
    await app.endpoint()
    await app.emit('user.created')
    await app.settle()
    expect(app.received).toHaveLength(1)
    expect(privacy().$ERROR_CODES).toHaveProperty('CONSENT_REQUIRED')
    expect(sso().$ERROR_CODES).toHaveProperty('SSO_NOT_FOUND')
    expect(ssoSetup().$ERROR_CODES).toHaveProperty('SSO_SETUP_NOT_FOUND')
    expect(scim().$ERROR_CODES).toHaveProperty('SCIM_TOKEN_NOT_FOUND')
    expect(webhooks().$ERROR_CODES).toHaveProperty('WEBHOOK_NOT_FOUND')
  })
})
