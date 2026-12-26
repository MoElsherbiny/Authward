import { describe, expect, it } from 'vitest'
import { Browser, PASSWORD } from './fixtures/harness'
import { FakeIdp } from './fixtures/idp'
import { ssoAuth } from './fixtures/sso'

const ADA = { sub: 'okta-ada', email: 'ada@acme.com', name: 'Ada', groups: ['admins'] }

describe('sso sign-in', () => {
  it('creates the user at first sign-in and gives the role their groups map to', async () => {
    // Arrange
    const { auth, events, setUp, signInAs, members } = ssoAuth()
    const { organizationId, connection } = await setUp()

    // Act
    const { browser, start, location } = await signInAs(ADA, {
      email: 'ada@acme.com',
      callbackURL: '/home',
      newUserCallbackURL: '/welcome',
    })
    const session = await browser.json<{ user: { email: string; emailVerified: boolean } }>(
      '/get-session',
    )
    const account = await (await auth.$context).store.findOne<{ providerId: string }>('account', [
      { field: 'accountId', value: 'okta-ada' },
    ])

    // Assert
    const url = new URL(start)
    expect(url.origin).toBe('https://idp1.example')
    expect(url.searchParams.get('login_hint')).toBe('ada@acme.com')
    expect(url.searchParams.get('redirect_uri')).toBe('http://app.test/api/auth/sso/callback/acme')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(location).toBe('/welcome')
    expect(session.data.user).toMatchObject({ email: 'ada@acme.com', emailVerified: true })
    expect(account?.providerId).toBe(`sso-${connection.id}`)
    expect((await members(organizationId)).map((member) => member.role).sort()).toEqual([
      'admin',
      'owner',
    ])
    expect(events.map((event) => event.type)).toEqual(
      expect.arrayContaining(['user.created', 'organization.member-added', 'sso.sign-in']),
    )
  })

  it('sends the client secret to the token route and gives the default role', async () => {
    // Arrange
    const { idp, setUp, signInAs, members } = ssoAuth()
    const { organizationId } = await setUp()

    // Act
    const { location } = await signInAs({ sub: 'okta-bo', email: 'bo@acme.com' })

    // Assert
    const sent = idp.tokenRequests[0]
    const basic = atob((sent?.authorization ?? '').replace(/^Basic /, ''))
    const secret = sent?.body.get('client_secret') ?? decodeURIComponent(basic.split(':')[1] ?? '')
    expect(location).toBe('/')
    expect(secret).toBe('idp-client-secret')
    expect((await members(organizationId)).map((member) => member.role)).toContain('member')
  })

  it('refuses an email outside the verified domains', async () => {
    // Arrange
    const { setUp, signInAs } = ssoAuth()
    await setUp()

    // Act
    const { browser, location } = await signInAs(
      { sub: 'okta-eve', email: 'eve@evil.com' },
      { providerId: 'acme', errorCallbackURL: '/oops' },
    )
    const nobody = await signInAs({ sub: 'okta-nil' }, { providerId: 'acme' })

    // Assert
    expect(location).toBe('/oops?error=sso_email_not_allowed')
    expect(browser.has('session_token')).toBe(false)
    expect(nobody.location).toContain('error=sso_email_not_allowed')
  })

  it('links a verified user, and takes an unverified account back from whoever made it', async () => {
    // Arrange
    const { auth, person, setUp, signInAs } = ssoAuth()
    await setUp()
    const verified = await person('ada@acme.com')
    const squatter = await person('bo@acme.com', { verified: false })

    // Act
    const linked = await signInAs(ADA)
    const me = await linked.browser.json<{ user: { id: string } }>('/get-session')
    const owner = await signInAs({ sub: 'okta-bo', email: 'bo@acme.com' })
    const squatterSession = await squatter.browser.json('/get-session')
    const squatterPassword = await new Browser(auth).json('/sign-in/email', {
      body: { email: 'bo@acme.com', password: PASSWORD },
    })

    // Assert
    expect(me.data.user.id).toBe(verified.id)
    expect(owner.browser.has('session_token')).toBe(true)
    expect(squatterSession.data).toBeNull()
    expect(squatterPassword.status).toBe(401)
  })

  it('never changes an owner, and updates other roles from the groups', async () => {
    // Arrange
    const { setUp, signInAs, members } = ssoAuth()
    const { owner, organizationId } = await setUp()

    // Act
    await signInAs({ sub: 'okta-owner', email: 'owner@acme.com', groups: [] })
    await signInAs(ADA)
    await signInAs({ ...ADA, groups: [] })

    // Assert
    const roles = Object.fromEntries((await members(organizationId)).map((m) => [m.userId, m.role]))
    expect(roles[owner.id]).toBe('owner')
    expect(Object.values(roles).sort()).toEqual(['member', 'owner'])
  })

  it('refuses a replayed callback and a disabled connection', async () => {
    // Arrange
    const { auth, idp, setUp, signInAs } = ssoAuth()
    const { connection } = await setUp()
    const browser = new Browser(auth)
    const start = await browser.json<{ url: string }>('/sign-in/sso', {
      body: { email: ADA.email },
    })
    const path = idp.approve(start.data.url, ADA)

    // Act
    await browser.call(path)
    await browser.call('/sign-out', { post: true })
    const replay = await browser.call(path)
    const stranger = await new Browser(auth).call(idp.approve(start.data.url, ADA))
    await auth.api.updateSsoConnection({ body: { id: connection.id, enabled: false } })
    const off = await browser.json('/sign-in/sso', { body: { email: ADA.email } })
    const late = signInAs(ADA)

    // Assert
    expect(replay.headers.get('location')).toContain('error=state_mismatch')
    expect(stranger.headers.get('location')).toContain('error=state_mismatch')
    expect(off).toMatchObject({ status: 404, data: { code: 'SSO_NOT_FOUND' } })
    await expect(late).rejects.toThrow(/start failed/)
  })

  it('finds the connection by email, slug or provider id', async () => {
    // Arrange
    const second = new FakeIdp('second')
    const { auth, connect, setUp, signInAs } = ssoAuth({}, [new FakeIdp('first'), second])
    const { organizationId } = await setUp()
    const browser = new Browser(auth)

    // Act
    const bySlug = await signInAs(ADA, { organizationSlug: 'acme' })
    await connect(organizationId, 'acme-azure', second)
    const choose = await browser.json('/sign-in/sso', { body: { email: ADA.email } })
    const picked = await signInAs(
      ADA,
      { email: ADA.email, providerId: 'acme-azure' },
      browser,
      second,
    )
    const unknown = await browser.json('/sign-in/sso', { body: { email: 'x@nowhere.com' } })
    const mismatch = await browser.json('/sign-in/sso', {
      body: { email: 'x@nowhere.com', providerId: 'acme' },
    })
    const empty = await browser.json('/sign-in/sso', { body: {} })

    // Assert
    expect(bySlug.location).toBe('/')
    expect(choose).toMatchObject({ status: 400, data: { code: 'SSO_CHOOSE_CONNECTION' } })
    expect(picked.location).toBe('/')
    expect(unknown).toMatchObject({ status: 404, data: { code: 'SSO_NOT_FOUND' } })
    expect(mismatch.status).toBe(404)
    expect(empty.status).toBe(400)
  })

  it('refuses a callback URL on another site', async () => {
    // Arrange
    const { auth, setUp } = ssoAuth()
    await setUp()

    // Act
    const answer = await new Browser(auth).json('/sign-in/sso', {
      body: { email: ADA.email, callbackURL: 'https://evil.example/steal' },
    })

    // Assert
    expect(answer).toMatchObject({ status: 400, data: { code: 'INVALID_CALLBACK_URL' } })
  })
})
