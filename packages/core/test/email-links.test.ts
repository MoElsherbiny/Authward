import { describe, expect, it } from 'vitest'
import type { AuthOptions } from '../src/options/types'
import { confirmLink, emailAuth, openLink, PASSWORD, request, signUp } from './fixtures/email-auth'

const verification = { emailAndPassword: { enabled: true, requireEmailVerification: true } }

/** Signs up in one browser. The link then goes to an inbox a scanner also reads. */
async function pendingSignUp(extra: Partial<AuthOptions> = {}) {
  const setup = emailAuth({ ...verification, ...extra })
  const response = await setup.auth.handler(
    request('/sign-up/email', {
      body: { name: 'Ada', email: 'ada@b.co', password: PASSWORD, callbackURL: '/in' },
    }),
  )
  const cookie = response.headers.getSetCookie()[0]?.split(';')[0] ?? ''
  const verified = () => setup.adapter.tables.user?.[0]?.emailVerified
  return { ...setup, cookie, url: setup.outbox.verification[0]?.url, verified }
}

describe('emailed links opened by a mail scanner', () => {
  it('shows a page and verifies nothing, however often the link is opened', async () => {
    // Arrange
    const { auth, url, verified } = await pendingSignUp()

    // Act
    const first = await auth.handler(openLink(url))
    await auth.handler(openLink(url))
    const html = await first.text()

    // Assert
    expect(first.status).toBe(200)
    expect(first.headers.get('content-security-policy')).toContain("default-src 'none'")
    expect(first.headers.get('referrer-policy')).toBe('same-origin')
    expect(html).toContain('<form method="post"')
    expect(verified()).toBe(false)
  })

  it('verifies when the person presses the button', async () => {
    // Arrange
    const { auth, url, verified } = await pendingSignUp()
    await auth.handler(openLink(url))

    // Act
    const response = await auth.handler(confirmLink(url))

    // Assert
    expect(response.headers.get('location')).toBe('/in')
    expect(verified()).toBe(true)
  })

  it('verifies at once in the browser that signed up, and only there', async () => {
    // Arrange
    const { auth, url, cookie, verified } = await pendingSignUp()
    const forged = `${cookie.slice(0, -3)}abc`

    // Act
    await auth.handler(openLink(url, forged))
    const afterForged = verified()
    await auth.handler(openLink(url, cookie))

    // Assert
    expect(afterForged).toBe(false)
    expect(verified()).toBe(true)
  })

  it('does not delete an account, or approve an email change, without the owner', async () => {
    // Arrange
    const links: string[] = []
    const { auth, adapter } = emailAuth({
      user: {
        changeEmail: {
          enabled: true,
          sendChangeEmailConfirmation: (data) => void links.push(data.url),
        },
        deleteUser: {
          enabled: true,
          sendDeleteAccountVerification: (data) => void links.push(data.url),
        },
      },
    })
    const { cookie } = await signUp(auth)
    const row = adapter.tables.user?.[0]
    if (row) row.emailVerified = true
    await auth.handler(request('/change-email', { cookie, body: { newEmail: 'evil@b.co' } }))
    await auth.handler(request('/delete-user', { cookie, body: {} }))

    // Act
    const titles = await Promise.all(
      links.map(async (link) => (await auth.handler(openLink(link))).text()),
    )

    // Assert
    expect(titles[0]).toContain('Change your email address?')
    expect(titles[1]).toContain('Delete your account?')
    expect(adapter.tables.user).toHaveLength(1)
  })

  it('follows emailLinks.confirm and sends people to a confirm page of the app', async () => {
    // Arrange
    const always = await pendingSignUp({ emailLinks: { confirm: 'always' } })
    const never = await pendingSignUp({ emailLinks: { confirm: 'never' } })
    const own = await pendingSignUp({ emailLinks: { confirmURL: '/confirm' } })

    // Act
    await always.auth.handler(openLink(always.url, always.cookie))
    await never.auth.handler(openLink(never.url))
    const response = await own.auth.handler(openLink(own.url))

    // Assert
    expect([always.verified(), never.verified(), own.verified()]).toEqual([false, true, false])
    const target = new URL(response.headers.get('location') ?? '', 'http://app.test')
    expect(target.pathname).toBe('/confirm')
    expect(target.searchParams.get('action')).toBe('verify-email')
    expect(target.searchParams.get('token')).toBeTruthy()
  })

  it('acts for the app itself, when its server calls auth.api with no request', async () => {
    // Arrange
    const { auth, outbox, verified } = await pendingSignUp()

    // Act
    await auth.api.verifyEmail({ query: { token: outbox.verification[0]?.token ?? '' } })

    // Assert
    expect(verified()).toBe(true)
  })

  it('refuses a button press that comes from another site', async () => {
    // Arrange
    const { auth, url, verified, cookie } = await pendingSignUp()
    const post = confirmLink(url)
    const type = post.headers.get('content-type') ?? ''
    const headers = { origin: 'https://evil.example', cookie, 'content-type': type }

    // Act
    const response = await auth.handler(new Request(post, { headers }))

    // Assert
    expect(response.status).toBe(403)
    expect(verified()).toBe(false)
  })

  it('asks for a recent sign-in before it emails a deletion link', async () => {
    // Arrange
    const links: string[] = []
    const { auth, adapter } = emailAuth({
      user: {
        deleteUser: {
          enabled: true,
          sendDeleteAccountVerification: (data) => void links.push(data.url),
        },
      },
    })
    const { cookie } = await signUp(auth)
    const session = adapter.tables.session?.[0]
    if (session) session.createdAt = new Date(Date.now() - 3_600_000)

    // Act
    const response = await auth.handler(request('/delete-user', { cookie, body: {} }))

    // Assert
    expect(((await response.json()) as { code: string }).code).toBe('SESSION_NOT_FRESH')
    expect(links).toHaveLength(0)
  })
})
