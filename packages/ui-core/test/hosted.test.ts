import { describe, expect, it } from 'vitest'
import {
  type AuthPageName,
  accountSections,
  authPageNames,
  authPageRedirect,
  defaultFeatures,
  featuresFrom,
  fetchFeatures,
  resolveAuthPage,
  toAuthPageSession,
} from '../src'
import { fail, fakeClient, ok } from './fake-client'

function route(address: string, pages: readonly AuthPageName[] = authPageNames) {
  const url = new URL(address, 'https://app.test')
  const resolved = resolveAuthPage(url.pathname, url.searchParams, { pages, home: '/app' })
  if (!resolved) throw new Error(`no page at ${address}`)
  return resolved
}

describe('addresses other parts of Authward send people to', () => {
  it('reads the link from an invitation email, and keeps it through sign-in', () => {
    // Act
    const page = route('/auth/accept-invitation?invitationId=inv_1')
    const signUp = route(page.links.signUp ?? '')
    // Assert
    expect(page.invitationId).toBe('inv_1')
    expect(signUp.next).toBe('/auth/accept-invitation?invitationId=inv_1')
    expect(authPageRedirect(page, false)).toBeNull()
  })

  it('opens the second step after a redirect, then goes on', () => {
    // Act
    const page = route('/auth/two-factor?next=%2Fbilling&challenge=totp&methods=totp,backup-code')
    const passed = route('/auth/two-factor?next=%2Fbilling')
    // Assert
    expect(page.page).toBe('two-factor')
    expect(page.challenge).toEqual({ method: 'totp', methods: ['totp', 'backup-code'] })
    expect(authPageRedirect(page, false)).toBeNull()
    expect(authPageRedirect(passed, true)).toBe('/billing')
  })

  it('shows a failed redirect on the sign-in page, in our words only', () => {
    // Act
    const known = route('/auth/two-factor?error=access_denied')
    const odd = route('/auth/sign-in?error=<b>call%20us</b>')
    // Assert
    expect([known.page, known.error?.message]).toEqual(['sign-in', 'errors.accessDenied'])
    expect(odd.error).toEqual({ code: 'UNKNOWN_ERROR', status: 0, message: 'errors.generic' })
  })

  it('shows the form with prompt=login, even to someone who is signed in', () => {
    // Arrange
    const authorize = '%2Fapi%2Fauth%2Foidc%2Fauthorize%3Fclient_id%3D1'
    // Act
    const again = route(`/auth/sign-in?callbackURL=${authorize}&prompt=login&login_hint=a@b.co`)
    const plain = route(`/auth/sign-in?callbackURL=${authorize}`)
    // Assert
    expect(authPageRedirect(again, true)).toBeNull()
    expect(again.email).toBe('a@b.co')
    expect(authPageRedirect(plain, true)).toBe('/api/auth/oidc/authorize?client_id=1')
  })

  it.each([
    ['/auth/consent?consent_request=req_1', 'request', 'req_1'],
    ['/auth/logout?logout_request=out_1', 'request', 'out_1'],
    ['/auth/device?user_code=WDJB-MJHT', 'userCode', 'WDJB-MJHT'],
  ] as const)('comes back to %s after signing in', (address, field, value) => {
    // Act
    const page = route(address)
    // Assert
    expect(page[field]).toBe(value)
    expect(route(page.signInHref).next).toBe(address)
    expect(route(page.links.reauthenticate ?? '')).toMatchObject({
      signInAgain: true,
      next: address,
    })
  })
})

describe('what the server has turned on', () => {
  it('reads /ui-config, and treats anything odd as off', async () => {
    // Arrange
    const client = fakeClient()
    const plugins = { 'magic-link': {}, saml: {}, 'trusted-devices': { days: 7 } }
    const emailPassword = { enabled: true, signUp: false, minPasswordLength: 12 }
    const providers = [{ id: 'github', label: 'GitHub' }, { id: 3 }]
    client.reply('/ui-config', ok({ emailPassword, providers, plugins, hasPassword: false }))
    client.reply('/ui-config', fail('NOT_FOUND', 404))
    // Act
    const features = await fetchFeatures(client)
    const missing = await fetchFeatures(client)
    // Assert
    expect(features).toMatchObject({
      password: true,
      signUp: false,
      minPasswordLength: 12,
      providers: [{ id: 'github', label: 'GitHub' }],
      magicLink: true,
      emailCode: false,
      sso: ['saml'],
      trustDeviceDays: 7,
      hasPassword: false,
    })
    expect(missing).toBeNull()
    expect(featuresFrom('nonsense')).toMatchObject({ password: false, trustDeviceDays: 0 })
  })

  it('leaves out the account settings that would be refused', () => {
    // Act
    const plain = accountSections(defaultFeatures)
    const social = accountSections({ ...defaultFeatures, hasPassword: false, twoFactor: true })
    const chosen = accountSections(defaultFeatures, { changeEmail: true, providers: [] })
    // Assert
    expect(plain).toMatchObject({ changeEmail: false, password: 'change', providers: null })
    expect(social).toMatchObject({ password: 'set', twoFactor: true, askPassword: false })
    expect(chosen).toMatchObject({ changeEmail: true, providers: [] })
  })

  it('passes on only what the pages need from a session', () => {
    // Act
    const session = toAuthPageSession({
      user: { id: 'u1', name: 'Ada', twoFactorEnabled: true, role: 'admin' } as { id: string },
      session: { id: 's1', activeOrganizationId: 'org_1', ipAddress: '::1' } as { id: string },
    })
    // Assert
    expect(session).toEqual({
      user: { id: 'u1', name: 'Ada', email: null, image: null, twoFactorEnabled: true },
      session: { id: 's1', activeOrganizationId: 'org_1' },
    })
  })
})
