import { describe, expect, it } from 'vitest'
import { dohTxt } from '../src/sso/settings'
import { Browser } from './fixtures/harness'
import { FakeIdp } from './fixtures/idp'
import { ssoAuth } from './fixtures/sso'

describe('sso safety', () => {
  it('stops new users when sign-up is off, and new members at the limit', async () => {
    // Arrange
    const closed = ssoAuth({ disableSignUp: true })
    const full = ssoAuth({ membershipLimit: 1 })
    await closed.setUp()
    const { organizationId } = await full.setUp()

    // Act
    const refused = await closed.signInAs({ sub: 'okta-new', email: 'new@acme.com' })
    const signedIn = await full.signInAs({ sub: 'okta-new', email: 'new@acme.com' })

    // Assert
    expect(refused.location).toContain('error=signup_disabled')
    expect(signedIn.browser.has('session_token')).toBe(true)
    expect(await full.members(organizationId)).toHaveLength(1)
  })

  it("can't reach old accounts through a reused provider id", async () => {
    // Arrange
    const evil = new FakeIdp('evil')
    const { auth, connect, setUp, signInAs, organizationOf, verifyDomain } = ssoAuth({}, [
      new FakeIdp('good'),
      evil,
    ])
    const { connection } = await setUp()
    const victim = await signInAs({ sub: 'shared-sub', email: 'ada@acme.com' })
    const victimId = (await victim.browser.json<{ user: { id: string } }>('/get-session')).data.user
      .id
    await auth.api.deleteSsoConnection({ body: { id: connection.id } })
    const mallory = await organizationOf('Evil', 'boss@evil.com')
    await verifyDomain(mallory.organizationId, 'evil.com')
    await connect(mallory.organizationId, 'acme', evil)

    // Act
    const attack = await signInAs(
      { sub: 'shared-sub', email: 'mallory@evil.com' },
      { providerId: 'acme' },
      undefined,
      evil,
    )
    const who = await attack.browser.json<{ user: { id: string; email: string } }>('/get-session')
    const links = await (await auth.$context).store.findMany('account', {
      where: [{ field: 'providerId', value: `sso-${connection.id}` }],
    })

    // Assert
    expect(who.data.user.id).not.toBe(victimId)
    expect(who.data.user.email).toBe('mallory@evil.com')
    expect(links).toHaveLength(0)
  })

  it('drops links when the issuer changes', async () => {
    // Arrange
    const next = new FakeIdp('next')
    const { auth, setUp, signInAs } = ssoAuth({}, [new FakeIdp('first-issuer'), next])
    const { connection } = await setUp()
    await signInAs({ sub: 'okta-ada', email: 'ada@acme.com' })
    const store = (await auth.$context).store
    const count = () =>
      store.count('account', [{ field: 'providerId', value: `sso-${connection.id}` }])
    const before = await count()

    // Act
    await auth.api.updateSsoConnection({ body: { id: connection.id, issuer: next.issuer } })

    // Assert
    expect(before).toBe(1)
    expect(await count()).toBe(0)
  })

  it('reads a single group sent as a string and skips roles it may not give', async () => {
    // Arrange
    const { setUp, signInAs, members } = ssoAuth({
      assignableRoles: ['member', 'admin', 'auditor'],
    })
    const { organizationId } = await setUp({
      roleMapping: { audit: 'auditor', admins: 'admin' },
      defaultRole: 'member',
    })

    // Act
    await signInAs({ sub: 'okta-a', email: 'a@acme.com', groups: 'audit' })
    await signInAs({ sub: 'okta-b', email: 'b@acme.com', groups: [7, 'admins'] })

    // Assert
    const roles = (await members(organizationId)).map((member) => member.role).sort()
    expect(roles).toEqual(['admin', 'auditor', 'owner'])
  })

  it('reports an error from the identity provider without signing in', async () => {
    // Arrange
    const { auth, setUp } = ssoAuth()
    await setUp()
    const browser = new Browser(auth)
    const start = await browser.json<{ url: string }>('/sign-in/sso', {
      body: { email: 'ada@acme.com', errorCallbackURL: '/oops' },
    })
    const state = new URL(start.data.url).searchParams.get('state') ?? ''

    // Act
    const denied = await browser.call(`/sso/callback/acme?error=access_denied&state=${state}`)
    const ghost = await browser.call('/sso/callback/nobody?code=x&state=y')

    // Assert
    expect(denied.headers.get('location')).toBe('/oops?error=access_denied')
    expect(ghost.headers.get('location')).toContain('error=sso_not_found')
    expect(browser.has('session_token')).toBe(false)
  })

  it('takes a missing email from userinfo about the same user', async () => {
    // Arrange
    const idp = new FakeIdp('quiet')
    idp.emailFromUserInfo = true
    const { setUp, signInAs } = ssoAuth({}, [idp])
    await setUp()

    // Act
    const { browser, location } = await signInAs({ sub: 'q-1', email: 'quinn@acme.com' })
    const me = await browser.json<{ user: { email: string } }>('/get-session')

    // Assert
    expect(location).toBe('/')
    expect(me.data.user.email).toBe('quinn@acme.com')
  })

  it('reads TXT records over DNS over HTTPS', async () => {
    // Arrange
    const asked: string[] = []
    const fetch = async (input: RequestInfo | URL) => {
      asked.push(String(input))
      return new Response(
        JSON.stringify({
          Answer: [
            { type: 16, data: '"authward-verification=" "abc"' },
            { type: 5, data: 'cname.example.' },
            { type: 16, data: 'bare' },
          ],
        }),
      )
    }

    // Act
    const records = await dohTxt(fetch, '_authward-verification.acme.com')
    const failed = dohTxt(async () => new Response('', { status: 500 }), 'x.com')

    // Assert
    expect(records).toEqual(['authward-verification=abc', 'bare'])
    expect(asked[0]).toBe(
      'https://cloudflare-dns.com/dns-query?name=_authward-verification.acme.com&type=TXT',
    )
    await expect(failed).rejects.toMatchObject({ code: 'INTERNAL_ERROR' })
  })

  it('refuses an issuer whose host points at a private address', async () => {
    // Arrange
    const idp = new FakeIdp('internal-idp')
    const { organizationOf, verifyDomain, connect } = ssoAuth(
      {
        resolveHost: async (host) => (host === 'internal-idp.example' ? ['10.0.0.8'] : ['1.1.1.1']),
      },
      [idp],
    )
    const { organizationId } = await organizationOf('Acme', 'owner@acme.com')
    await verifyDomain(organizationId, 'acme.com')

    // Act
    const added = connect(organizationId, 'acme', idp)

    // Assert
    await expect(added).rejects.toMatchObject({ code: 'SSO_ISSUER_INVALID' })
  })
})
