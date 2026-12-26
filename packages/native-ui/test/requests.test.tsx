import { Linking } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AcceptInvitation,
  ApiKeys,
  AuthScreen,
  Consent,
  DeviceApproval,
  Logout,
  OrganizationMembers,
  SetPassword,
  SignIn,
  TwoFactor,
} from '../src'
import { violations } from './axe'
import { button, byLabel, fakeClient, flush, press, render, type } from './render'

afterEach(() => {
  document.body.innerHTML = ''
})

const ok = (data: unknown) => ({ data, error: null })
const fail = (code: string, status: number) => ({
  data: null,
  error: { status, code, message: code },
})
const heading = (container: HTMLElement) => container.querySelector('h2')?.textContent

describe('request screens (React Native)', () => {
  it('approves a device after saying what asked, when and from where', async () => {
    // Arrange
    const client = fakeClient()
    const device = {
      userCode: 'ABCD-EFGH',
      clientName: 'TV app',
      requestedAt: '2026-05-01T10:00:00.000Z',
      ipAddress: '203.0.113.7',
      userAgent: 'curl/8.0',
      status: 'pending',
    }
    client.reply('/device', ok(device))
    const { container } = await render(<DeviceApproval userCode="ABCD-EFGH" />, { client })
    // Act
    await press(button(container, 'Continue'))
    const facts = container.textContent
    await press(button(container, 'Yes, sign it in'))
    // Assert
    expect(facts).toContain('TV app')
    expect(facts).toContain('203.0.113.7')
    expect(heading(container)).toBe('Your device is signed in')
  })

  it('says what an app asks for, and opens the address of the answer', async () => {
    // Arrange
    const client = fakeClient()
    const open = vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
    const next = 'com.example.notes:/callback?code=1'
    client.reply(
      '/oidc/consent',
      ok({
        clientName: 'Notes',
        clientHost: null,
        verified: false,
        scopes: ['openid', 'email'],
        redirectOrigin: 'https://notes.test',
        redirectKind: 'web',
      }),
    )
    client.reply('/oidc/consent', ok({ redirectTo: next }))
    // Act
    const { container } = await render(<Consent consentRequest="req_1" />, { client })
    await flush()
    const question = container.textContent
    const scopes = container.querySelectorAll('li, [role="listitem"]').length
    await press(button(container, 'Allow'))
    // Assert
    expect(question).toContain('Notes')
    expect(question).toContain('https://notes.test')
    expect(scopes).toBe(2)
    expect(open).toHaveBeenCalledWith(next)
    open.mockRestore()
  })

  it('asks before signing out for another app', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/oidc/logout/confirm', ok({ clientName: 'Notes', redirectOrigin: null }))
    // Act
    const { container } = await render(<Logout logoutRequest="out_1" />, { client })
    await flush()
    const asked = [heading(container), client.requests.length]
    await press(button(container, 'Sign out'))
    // Assert
    expect(asked).toEqual(['Sign out for Notes?', 1])
    expect(client.requests).toHaveLength(2)
  })

  it('sends someone who is signed out to sign in before they answer an invitation', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/get-invitation', fail('UNAUTHORIZED', 401))
    // Act
    const { container } = await render(<AcceptInvitation invitationId="inv_1" />, {
      client,
      links: { signIn: '/in', signUp: '/up' },
      onNavigate: vi.fn(),
    })
    await flush()
    // Assert
    expect(container.querySelectorAll('[role="link"]')).toHaveLength(2)
  })
})

describe('more of the provider (React Native)', () => {
  it('asks for a code when the server wants one, then sends the change again', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/api-key/list', ok({ apiKeys: [] }))
    client.reply('/api-key/create', fail('STEP_UP_REQUIRED', 403))
    client.reply('/api-key/create', ok({ id: 'k1', key: 'ag_secret' }))
    const { container } = await render(<ApiKeys />, { client })
    await flush()
    await type(byLabel(container, 'Key name'), 'CI')
    // Act
    await press(button(container, 'Create key'))
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')
    const found = dialog ? await violations(dialog) : ['no dialog']
    await type(dialog && byLabel(dialog, 'Code'), '123456')
    await press(dialog && button(dialog, 'Confirm'))
    await flush()
    // Assert
    expect(found).toEqual([])
    const tries = client.requests.filter((r) => r.path === '/api-key/create')
    expect(tries).toHaveLength(2)
    expect(container.textContent).toContain('ag_secret')
  })

  it('asks for the password when the last sign-in is too old', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/set-password', fail('SESSION_NOT_FRESH', 403))
    const { container } = await render(<SetPassword />, { client })
    const secret = 'correct horse battery staple'
    await type(byLabel(container, 'New password'), secret)
    await type(byLabel(container, 'Confirm password'), secret)
    // Act
    await press(button(container, 'Set a password'))
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')
    const found = dialog ? await violations(dialog) : ['no dialog']
    await type(dialog && byLabel(dialog, 'Password'), 'my password')
    await press(dialog && button(dialog, 'Confirm'))
    await flush()
    // Assert
    expect(found).toEqual([])
    expect(client.requests.map((r) => r.path)).toEqual([
      '/set-password',
      '/confirm-password',
      '/set-password',
    ])
  })

  it('finishes a second step on its own, and counts down between codes', async () => {
    // Arrange
    const client = fakeClient()
    const onSignedIn = vi.fn()
    const challenge = { method: 'sms', methods: ['sms', 'backup-code'] }
    const { container } = await render(
      <TwoFactor challenge={challenge} onSignedIn={onSignedIn} />,
      { client },
    )
    // Act
    await press(button(container, 'Send again'))
    const waiting = container.textContent
    await type(container.querySelector('input'), '123456')
    await press(button(container, 'Verify'))
    // Assert
    expect(waiting).toMatch(/Send again in \d+s/)
    expect(onSignedIn).toHaveBeenCalledOnce()
  })

  it('gives an account without a password its first one', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(<SetPassword />, { client })
    const secret = 'correct horse battery staple'
    // Act
    await type(byLabel(container, 'New password'), secret)
    await type(byLabel(container, 'Confirm password'), secret)
    await press(button(container, 'Set a password'))
    // Assert
    expect(client.requests.map((r) => r.path)).toEqual(['/set-password'])
  })

  it('manages the organization that is open now, and keeps typed text while nothing changed', async () => {
    // Arrange
    const client = fakeClient()
    const view = (id: string) => (
      <OrganizationMembers organizationId={id} roles={['member', 'admin']} />
    )
    const { container, rerender } = await render(view('org_acme'), { client })
    await flush()
    await type(byLabel(container, 'Email'), 'half-typed')
    // Act
    await rerender(view('org_acme'))
    const kept = byLabel(container, 'Email')?.value
    await rerender(view('org_beta'))
    await flush()
    // Assert
    const lists = client.requests.filter((r) => r.path === '/organization/list-members')
    expect(kept).toBe('half-typed')
    expect(lists.map((r) => r.query?.organizationId)).toEqual(['org_acme', 'org_beta'])
    expect(byLabel(container, 'Email')?.value).toBe('')
  })

  it('takes a logo, styles per element and values for one color scheme', async () => {
    // Arrange
    const logo = { src: 'https://cdn.test/logo.png', alt: 'Acme' }
    const provider = {
      client: fakeClient(),
      logo,
      theme: { accent: '#111111', dark: { accent: '#7c3aed' } },
      styles: { card: { padding: 5 } },
      colorScheme: 'dark',
    } as const
    const screen = (
      <AuthScreen>
        <SignIn />
      </AuthScreen>
    )
    // Act
    const { container } = await render(screen, provider)
    // Assert
    const accent = getComputedStyle(button(container, 'Sign in') as HTMLElement).backgroundColor
    expect(container.innerHTML).toContain('https://cdn.test/logo.png')
    expect(accent).toMatch(/124,\s*58,\s*237|7c3aed/i)
    const card = container.querySelector('[data-testid="ag-step-credentials"]') as HTMLElement
    expect(getComputedStyle(card).paddingTop).toBe('5px')
  })
})
