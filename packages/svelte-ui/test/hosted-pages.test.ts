import { type AuthPageName, authPageNames, resolveAuthPage } from '@authward/ui-core'
import { mount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ok } from '../../../tooling/ui-tests/kit'
import { AuthPage } from '../src'
import { button, byLabel, click, fakeClient, flush, submit, type } from './render'

afterEach(() => {
  document.body.replaceChildren()
})

const user = { id: 'u1', name: 'Ada', email: 'ada@example.com', image: null }
const session = (activeOrganizationId: string | null) => ({
  user: { ...user, twoFactorEnabled: true },
  session: { id: 's1', activeOrganizationId },
})

/** Opens a hosted page the way an app's route does. */
async function open(address: string, props: Record<string, unknown> = {}) {
  const url = new URL(address, 'https://app.test')
  const route = resolveAuthPage(url.pathname, url.search, { pages: authPageNames })
  if (!route) throw new Error(`no page at ${address}`)
  const client = fakeClient()
  const navigate = vi.fn()
  const root = document.createElement('div')
  document.body.append(root)
  const all = { client, route, navigate, features: { password: true }, ...props }
  mount(AuthPage, { target: root, props: all })
  await flush()
  return { root, navigate, client }
}

const heading = (root: HTMLElement): string | undefined =>
  root.querySelector('h2')?.textContent?.trim()

describe('hosted pages (Svelte)', () => {
  it.each<[AuthPageName, string, string]>([
    ['sign-up', '', 'Create your account'],
    ['email-code', '', 'Sign in with a code'],
    ['phone-code', '', 'Sign in with your phone'],
    ['sso', '', 'Single sign-on'],
    ['forgot-password', '', 'Reset your password'],
    ['reset-password', '?token=tok123', 'Choose a new password'],
    ['reset-password', '', 'This link doesn’t work'],
    ['magic-link', '', 'Sign in with email'],
    ['logout', '', 'This request doesn’t work'],
    ['accept-invitation', '', 'This invitation doesn’t work'],
  ])('shows %s%s with its own title', async (page, query, title) => {
    // Act
    const { root } = await open(`/auth/${page}${query}`)
    // Assert
    expect(root.querySelector('main')?.getAttribute('data-page')).toBe(page)
    expect(heading(root)).toBe(title)
  })

  it.each<AuthPageName>(['magic-link', 'email-code', 'sso', 'forgot-password', 'verify-email'])(
    'fills in ?email= on %s',
    async (page) => {
      // Act
      const { root } = await open(`/auth/${page}?email=ada%40example.com`)
      // Assert
      const input = root.querySelector<HTMLInputElement>('input[name="email"]')
      expect(input?.value).toBe('ada@example.com')
    },
  )

  it('fills the device’s code in, and asks for nothing until it is confirmed', async () => {
    // Act
    const { root, client } = await open('/auth/device?user_code=WDJBMJHT', {
      session: session(null),
    })
    // Assert
    expect(byLabel(root, 'Code on your device')?.value).toBe('WDJB-MJHT')
    expect(client.requests).toEqual([])
  })

  it('answers the consent request named in the address', async () => {
    // Act
    const signedIn = { session: session(null) }
    const { client } = await open('/auth/consent?consent_request=req_1', signedIn)
    // Assert
    expect(client.requests[0]?.path).toBe('/oidc/consent')
  })

  it('shows every account setting the server has on', async () => {
    // Arrange
    const features = {
      password: true,
      changeEmail: true,
      twoFactor: true,
      passkey: true,
      apiKeys: true,
      deleteAccount: true,
      providers: [{ id: 'github', label: 'GitHub' }],
    }
    // Act
    const { root } = await open('/auth/account?error=account_not_linked', {
      session: session(null),
      features,
    })
    // Assert
    expect([...root.querySelectorAll('h2')].map((item) => item.textContent)).toEqual([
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
    expect(root.querySelector('[role="alert"]')?.textContent?.trim()).not.toBe('')
    expect(button(root, 'Turn off')).toBeDefined()
  })

  it('shows no members without an open organization, and reloads after creating one', async () => {
    // Arrange
    const { root, client, navigate } = await open('/auth/organization', { session: session(null) })
    const cards = [...root.querySelectorAll('.ag-card')].map((card) =>
      card.getAttribute('data-step'),
    )
    client.reply('/organization/create', ok({ id: 'o1', slug: 'acme' }))
    // Act
    await type(byLabel(root, 'Organization name'), 'Acme')
    await submit(root)
    await flush()
    // Assert
    expect(cards).toEqual(['organizations', 'form'])
    expect(navigate).toHaveBeenCalledWith('/auth/organization')
  })

  it('tells the app about a switch instead of reloading when it asks to know', async () => {
    // Arrange
    const onsessionchange = vi.fn()
    const client = fakeClient()
    client.reply('/organization/list', ok([{ id: 'o1', name: 'Acme', slug: 'acme' }]))
    const props = { client, session: session('o1'), onsessionchange }
    const { root, navigate } = await open('/auth/organization', props)
    // Act
    await click(button(root, 'Open'))
    await flush()
    // Assert
    expect(onsessionchange).toHaveBeenCalledOnce()
    expect(navigate).not.toHaveBeenCalled()
  })
})
