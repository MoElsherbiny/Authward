// @vitest-environment node
import { type AuthPageName, authPageNames, resolveAuthPage } from '@authward/ui-core'
import { Window } from 'happy-dom'
import type { Component } from 'svelte'
import { render } from 'svelte/server'
import { afterEach, describe, expect, it } from 'vitest'
import * as Kit from '../src'
import Harness from './Harness.svelte'

const screens = Kit as unknown as Readonly<Record<string, unknown>>
const requests: string[] = []
const client = {
  $fetch: (async (request: { path: string }) => {
    requests.push(request.path)
    return { data: {}, error: null }
  }) as never,
}
const user = { id: 'u1', name: 'Ada', email: 'ada@example.com', image: null }
const session = {
  user: { ...user, twoFactorEnabled: false },
  session: { id: 's1', activeOrganizationId: 'o1' },
}
const EVERYTHING = {
  password: true,
  username: true,
  magicLink: true,
  emailCode: true,
  phoneCode: true,
  passkey: true,
  sso: ['sso' as const],
  twoFactor: true,
  changeEmail: true,
  deleteAccount: true,
  apiKeys: true,
  providers: [
    { id: 'github', label: 'GitHub', icon: '/github.svg' },
    { id: 'google', label: 'Google' },
  ],
}

afterEach(() => {
  requests.length = 0
})

/** The HTML as elements, without the styles. */
function parse(html: string) {
  const { body } = new Window().document
  body.innerHTML = html
  for (const style of body.querySelectorAll('style')) style.remove()
  return body
}
const text = (html: string): string => parse(html).textContent
const headings = (html: string): string[] =>
  [...parse(html).querySelectorAll('h2')].map((title) => title.textContent.trim())

/** The first HTML of a hosted page, before any script runs. */
function page(address: string, props: Record<string, unknown> = {}): string {
  const url = new URL(address, 'https://app.test')
  const route = resolveAuthPage(url.pathname, url.search, { pages: authPageNames })
  if (!route) throw new Error(`no page at ${address}`)
  const all = { client, route, features: EVERYTHING, ...props }
  return render(Kit.AuthPage, { props: all }).body
}
/** The first HTML of one screen in the provider. */
function screen(name: string, props = {}, settings = {}): string {
  // biome-ignore lint/suspicious/noExplicitAny: any screen, with its own props
  const Screen = screens[name] as Component<any>
  const provider = { client, ...settings }
  return render(Harness, { props: { provider, screen: Screen, props } }).body
}

describe('the first HTML of hosted pages', () => {
  it.each<[AuthPageName, string, string]>([
    ['sign-in', '', 'Sign in'],
    ['sign-up', '', 'Create your account'],
    ['two-factor', '?challenge=totp&methods=totp,email-otp', 'Two-step verification'],
    ['two-factor', '?challenge=passkey&methods=passkey', 'Two-step verification'],
    ['email-code', '', 'Sign in with a code'],
    ['phone-code', '', 'Sign in with your phone'],
    ['sso', '', 'Single sign-on'],
    ['forgot-password', '', 'Reset your password'],
    ['reset-password', '?token=tok123', 'Choose a new password'],
    ['reset-password', '', 'This link doesn’t work'],
    ['magic-link', '', 'Sign in with email'],
    ['accept-invitation', '?invitationId=inv_1', 'You’re invited'],
    ['accept-invitation', '', 'This invitation doesn’t work'],
    ['logout', '', 'This request doesn’t work'],
  ])('has the title of %s%s', (name, query, title) => {
    // Act
    const html = page(`/auth/${name}${query}`)
    // Assert
    expect(headings(html)).toEqual([title])
    expect(requests).toEqual([])
  })

  it('has the screens that need a session, and asks the server nothing yet', () => {
    // Act
    const device = page('/auth/device?user_code=WDJBMJHT', { session })
    const consent = page('/auth/consent?consent_request=req_1', { session })
    const organization = page('/auth/organization', { session })
    // Assert
    expect(device).toContain('value="WDJB-MJHT"')
    expect(text(consent)).toContain('Loading…')
    expect(headings(organization)).toEqual(['Organizations', 'Members', 'Create an organization'])
    expect(requests).toEqual([])
  })

  it('has every account setting that is on, and none that is off', () => {
    // Act
    const full = page('/auth/account?error=account_not_linked', { session })
    const small = page('/auth/account', { session, features: { password: false } })
    const first = page('/auth/account', { session, features: { hasPassword: false } })
    // Assert
    expect(headings(full)).toEqual([
      'Profile',
      'Email address',
      'Password',
      'Two-step verification',
      'Passkeys',
      'Signed-in devices',
      'Sign-in methods',
      'API keys',
      'Delete account',
    ])
    expect(headings(small)).toEqual(['Profile', 'Signed-in devices'])
    expect(headings(first)).toEqual(['Profile', 'Set a password', 'Signed-in devices'])
  })
})

describe('the first HTML of screens with options', () => {
  it('shows an error from a redirect, with or without the password form', () => {
    // Act
    const withForm = page('/auth/sign-in?error=state_mismatch')
    const without = page('/auth/sign-in?error=state_mismatch', { features: { password: false } })
    // Assert
    expect(text(withForm)).toContain('Start again.')
    expect(text(without)).toContain('Start again.')
    expect(without).not.toContain('type="password"')
  })

  it('leaves out the invite form, the personal account and the sign-up form when asked', () => {
    // Act
    const members = screen('OrganizationMembers', { canInvite: false })
    const switcher = screen('OrganizationSwitcher', { allowPersonal: false })
    const signUp = screen('SignUp', {}, { features: { signUp: false, emailCode: true } })
    // Assert
    expect(members).not.toContain('<form')
    expect(text(switcher)).not.toContain('Personal account')
    expect(signUp).not.toContain('<form')
    expect(text(signUp)).toContain('Email me a code')
  })

  it('offers a way back, text codes and a passkey only when they can work', () => {
    // Arrange
    const onback = (): void => {}
    const prompt = { onconfirmed: onback, oncancel: onback }
    const passkey = { signIn: async () => ({ data: {}, error: null }), register: undefined }
    // Act
    const back = [
      screen('MagicLink', { onback }),
      screen('EmailOtp', { onback }),
      screen('Sso', { onback }),
    ]
    const some = text(screen('StepUp', prompt, { features: { phoneCode: true, passkey: true } }))
    const all = text(
      screen('StepUp', prompt, { features: { phoneCode: true, passkey: true }, passkey }),
    )
    // Assert
    for (const html of back) expect(text(html)).toContain('Other ways to sign in')
    expect(some).toContain('Send a code to my phone')
    expect(some).not.toContain('Use a passkey')
    expect(all).toContain('Use a passkey')
  })
})
