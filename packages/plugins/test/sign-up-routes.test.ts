import { describe, expect, it } from 'vitest'
import { anonymous } from '../src/anonymous/plugin'
import { haveIBeenPwned } from '../src/have-i-been-pwned/plugin'
import { riskChecks } from '../src/risk-checks/plugin'
import { username } from '../src/username/plugin'
import { Browser, PASSWORD, pluginAuth } from './fixtures/harness'
import { ssoAuth } from './fixtures/sso'

type Answer = { code?: string; user?: { id: string } }

const signUp = (browser: Browser, email: string, password = PASSWORD) =>
  browser.json<Answer>('/sign-up/username', { body: { username: 'ada_99', email, password } })

// Each of these plugins acts when an account is made. A username sign-up makes one too.
describe('a sign-up with a username', () => {
  it('is refused on a domain whose organization requires SSO', async () => {
    // Arrange
    const setup = ssoAuth({}, undefined, [username()])
    const { organizationId } = await setup.setUp()
    await setup.auth.api.setOrganizationSettings({
      body: { organizationId, settings: { requireSso: true } },
    })

    // Act
    const refused = await signUp(new Browser(setup.auth), 'New@ACME.com')
    const elsewhere = await signUp(new Browser(setup.auth), 'new@other.com')

    // Assert
    expect(refused.data.code).toBe('SSO_REQUIRED')
    expect(elsewhere.status).toBe(200)
  })

  it('is refused with a leaked password', async () => {
    // Arrange
    const suffixes: string[] = []
    const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(PASSWORD))
    const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
    suffixes.push(`${hash.slice(5).toUpperCase()}:42`)
    const fetch = (async () => new Response(suffixes.join('\r\n'))) as typeof globalThis.fetch
    const { auth } = pluginAuth([haveIBeenPwned({ fetch }), username()])

    // Act
    const { data } = await signUp(new Browser(auth), 'ada@example.com')

    // Assert
    expect(data.code).toBe('PASSWORD_LEAKED')
  })

  it('takes over what a guest had', async () => {
    // Arrange
    const linked: string[] = []
    const onLinkAccount = ({ newUser }: { newUser: { id: string } }) => void linked.push(newUser.id)
    const { auth } = pluginAuth([anonymous({ onLinkAccount }), username()])
    const browser = new Browser(auth)
    await browser.json('/sign-in/anonymous', { post: true })

    // Act
    const { data } = await signUp(browser, 'ada@example.com')

    // Assert
    expect(linked).toEqual([data.user?.id])
  })

  it('starts the history that risk checks compare with', async () => {
    // Arrange
    const { auth } = pluginAuth([riskChecks(), username()])

    // Act
    await signUp(new Browser(auth), 'ada@example.com')

    // Assert
    const { store } = await auth.$context
    expect(await store.count('riskEvent', [])).toBe(1)
  })
})

describe('organization settings changed by the server', () => {
  it('leave a record of which settings changed', async () => {
    // Arrange
    const { auth, events, setUp } = ssoAuth()
    const { organizationId } = await setUp()

    // Act
    await auth.api.setOrganizationSettings({
      body: { organizationId, settings: { requireSso: true } },
    })

    // Assert
    expect(events.at(-1)).toMatchObject({
      type: 'organization.updated',
      userId: null,
      detail: { organizationId, fields: ['settings'], settings: ['requireSso'], via: 'server' },
    })
  })
})
