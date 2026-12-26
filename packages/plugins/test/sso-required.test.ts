import { describe, expect, it } from 'vitest'
import { emailOtp, magicLink, oneTimeToken } from '../src/index'
import { Browser, PASSWORD } from './fixtures/harness'
import { ssoAuth } from './fixtures/sso'

type Code = { code?: string }
const ADA = { sub: 'okta-ada', email: 'ada@acme.com', groups: [] }

async function acme() {
  const codes: string[] = []
  const links: string[] = []
  const setup = ssoAuth({}, undefined, [
    magicLink({ sendMagicLink: ({ url }) => void links.push(url) }),
    emailOtp({ sendVerificationOTP: ({ otp }) => void codes.push(otp) }),
    oneTimeToken(),
  ])
  const made = await setup.setUp()
  const { organizationId, owner } = made
  const ada = await setup.person('ada@acme.com')
  await setup.auth.api.addMember({ body: { organizationId, userId: ada.id, role: 'member' } })
  const require = (requireSso = true) =>
    owner.browser.json<Code>('/organization/update', {
      body: { organizationId, data: { settings: { requireSso } } },
    })
  const password = (email: string) =>
    new Browser(setup.auth).json<Code>('/sign-in/email', { body: { email, password: PASSWORD } })
  const open = (browser: Browser) =>
    browser.json<Code>(`/organization/list-members?organizationId=${organizationId}`)
  return { ...setup, ...made, ada, codes, links, require, password, open }
}

describe('an organization that requires SSO', () => {
  it('refuses passwords, links, codes and new accounts on its domain', async () => {
    // Arrange
    const { auth, codes, links, password, require } = await acme()
    const before = await password(ADA.email)
    const browser = new Browser(auth)
    await browser.json('/sign-in/magic-link', { body: { email: ADA.email } })
    await browser.json('/email-otp/send-verification-otp', {
      body: { email: ADA.email, type: 'sign-in' },
    })

    // Act
    const turnedOn = await require()
    const after = await password(ADA.email)
    const byCode = await browser.json<Code>('/sign-in/email-otp', {
      body: { email: ADA.email, otp: codes[0] },
    })
    const link = new URL(links[0] ?? '')
    const byLink = await browser.call(`${link.pathname.replace('/api/auth', '')}${link.search}`)
    const signUp = await browser.json<Code>('/sign-up/email', {
      body: { name: 'New', email: 'New@ACME.com', password: PASSWORD },
    })
    const elsewhere = await browser.json('/sign-up/email', {
      body: { name: 'New', email: 'new@other.com', password: PASSWORD },
    })

    // Assert
    expect([before.status, turnedOn.status]).toEqual([200, 200])
    for (const { data } of [after, byCode, signUp]) expect(data.code).toBe('SSO_REQUIRED')
    expect(byLink.headers.get('location') ?? (await byLink.text())).toMatch(/sso_required/i)
    expect(elsewhere.status).toBe(200)
  })

  it('lets people in through SSO, and only such a session opens the organization', async () => {
    // Arrange
    const { ada, open, require, signInAs } = await acme()
    await require()

    // Act
    const { browser } = await signInAs(ADA)
    const fromSso = await open(browser)
    const fromBefore = await open(ada.browser)

    // Assert
    expect(fromSso.status).toBe(200)
    expect(fromBefore.data.code).toBe('ORGANIZATION_SSO_REQUIRED')
  })

  it('carries the proof over when an SSO session is handed on', async () => {
    // Arrange
    const { auth, ada, open, require, signInAs } = await acme()
    await require()
    const handOn = async (from: Browser) => {
      const { data } = await from.json<{ token: string }>('/one-time-token/generate', {
        post: true,
      })
      const next = new Browser(auth)
      await next.json('/one-time-token/verify', { body: { token: data.token } })
      return open(next)
    }

    // Act
    const fromSso = await handOn((await signInAs(ADA)).browser)
    const fromPassword = await handOn(ada.browser)

    // Assert
    expect(fromSso.status).toBe(200)
    expect(fromPassword.data.code).toBe('ORGANIZATION_SSO_REQUIRED')
  })

  it('keeps a way in for owners, and records it', async () => {
    // Arrange
    const { events, open, owner, organizationId, password, require } = await acme()
    await require()

    // Act
    const signedIn = await password('owner@acme.com')
    const opened = await open(owner.browser)
    const turnedOff = await require(false)
    const everyone = await password(ADA.email)

    // Assert
    expect([signedIn, opened, turnedOff, everyone].map(({ status }) => status)).toEqual([
      200, 200, 200, 200,
    ])
    expect(events.find((event) => event.type === 'sso.bypassed-by-owner')?.detail).toEqual({
      organizationId,
      method: 'email-password',
    })
  })

  it('leaves guests from other domains alone', async () => {
    // Arrange
    const { auth, organizationId, open, person, require } = await acme()
    const guest = await person('guest@partner.com')
    await auth.api.addMember({ body: { organizationId, userId: guest.id, role: 'member' } })
    await require()

    // Act
    const opened = await open(guest.browser)

    // Assert
    expect(opened.status).toBe(200)
  })

  it('cannot be turned on before a domain and a connection work', async () => {
    // Arrange
    const { auth, organizationOf, verifyDomain } = ssoAuth()
    const { organizationId } = await organizationOf('Acme', 'owner@acme.com')
    const turnOn = () =>
      auth.api.setOrganizationSettings({ body: { organizationId, settings: { requireSso: true } } })

    // Act & Assert
    await expect(turnOn()).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    await verifyDomain(organizationId, 'acme.com')
    await expect(turnOn()).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })

  it('refuses a default role the organization plugin does not know', async () => {
    // Arrange
    const { auth } = ssoAuth({ assignableRoles: ['membr'], defaultRole: 'membr' })

    // Act & Assert
    await expect(auth.$context).rejects.toMatchObject({ code: 'INVALID_OPTIONS' })
  })
})
