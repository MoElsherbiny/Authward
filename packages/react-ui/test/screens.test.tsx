import { defineUiLocale } from '@authward/ui-core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthUIProvider, NavLink, SignIn, themeStyle, useAuthUI } from '../src'
import { byLabel, click, fakeClient, render, submit, type } from './render'

function Lonely(): null {
  useAuthUI()
  return null
}

const SCRIPT_URL = ['javascript', 'alert(1)'].join(':')

afterEach(() => {
  document.body.innerHTML = ''
})

describe('SignIn', () => {
  it('links every input to its label and announces errors', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(
      <AuthUIProvider client={client}>
        <SignIn />
      </AuthUIProvider>,
    )
    // Act
    await submit(container)
    // Assert
    const email = byLabel(container, 'Email')
    expect(email?.getAttribute('autocomplete')).toBe('username')
    expect(email?.getAttribute('aria-invalid')).toBe('true')
    const describedBy = email?.getAttribute('aria-describedby') ?? ''
    expect(container.querySelector(`[id="${describedBy}"]`)?.textContent).toBe(
      'Fill in this field.',
    )
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      'Check the highlighted fields.',
    )
    expect(client.requests).toHaveLength(0)
  })

  it('signs in and calls onSignedIn', async () => {
    // Arrange
    const client = fakeClient()
    const onSignedIn = vi.fn()
    const { container } = await render(
      <AuthUIProvider client={client} callbackURL="/app">
        <SignIn onSignedIn={onSignedIn} />
      </AuthUIProvider>,
    )
    // Act
    await type(byLabel(container, 'Email'), 'ada@example.com')
    await type(byLabel(container, 'Password'), 'secret pass')
    await submit(container)
    // Assert
    expect(onSignedIn).toHaveBeenCalledOnce()
    expect(client.requests[0]?.body).toEqual({
      email: 'ada@example.com',
      password: 'secret pass',
      callbackURL: '/app',
    })
    expect(container.querySelector('h2')?.textContent).toBe('You’re signed in')
  })

  it('shows the two-factor step, focuses its heading and switches methods', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/sign-in/email', {
      data: { challenge: 'totp', methods: ['totp', 'backup-code'] },
      error: null,
    })
    const { container } = await render(
      <AuthUIProvider client={client}>
        <SignIn />
      </AuthUIProvider>,
    )
    await type(byLabel(container, 'Email'), 'ada@example.com')
    await type(byLabel(container, 'Password'), 'secret pass')
    // Act
    await submit(container)
    const heading = container.querySelector('h2')
    const code = byLabel(container, 'Authenticator app')
    await click(
      [...container.querySelectorAll('button')].find((b) => b.textContent === 'Backup code'),
    )
    // Assert
    expect(heading?.textContent).toBe('Two-step verification')
    expect(document.activeElement?.tagName).toMatch(/H2|INPUT/)
    expect(code?.getAttribute('autocomplete')).toBe('one-time-code')
    expect(byLabel(container, 'Backup code')).not.toBeNull()
  })

  it('toggles password visibility with a pressed state', async () => {
    // Arrange
    const { container } = await render(
      <AuthUIProvider client={fakeClient()}>
        <SignIn />
      </AuthUIProvider>,
    )
    const toggle = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Show password',
    )
    // Act
    await click(toggle)
    // Assert
    expect(byLabel(container, 'Password')?.type).toBe('text')
    expect(toggle?.getAttribute('aria-pressed')).toBe('true')
  })
})

describe('provider', () => {
  it('renders Arabic right to left', async () => {
    // Act
    const { container } = await render(
      <AuthUIProvider client={fakeClient()} locale="ar-EG" colorScheme="dark">
        <SignIn />
      </AuthUIProvider>,
    )
    // Assert
    const root = container.querySelector('.ag-root')
    expect(root?.getAttribute('dir')).toBe('rtl')
    expect(root?.getAttribute('lang')).toBe('ar')
    expect(root?.getAttribute('data-theme')).toBe('dark')
    expect(byLabel(container, 'البريد الإلكتروني')).not.toBeNull()
  })

  it('renders wording as text, never as HTML', async () => {
    // Arrange
    const evil = defineUiLocale({
      code: 'xx',
      messages: { 'titles.signIn': '<img src=x onerror=alert(1)>' },
    })
    // Act
    const { container } = await render(
      <AuthUIProvider client={fakeClient()} locale={evil} unstyled>
        <SignIn />
      </AuthUIProvider>,
    )
    // Assert
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('h2')?.textContent).toBe('<img src=x onerror=alert(1)>')
    expect(container.querySelector('style')).toBeNull()
  })

  it('keeps only safe theme values', () => {
    expect(
      themeStyle({
        accent: '#7c3aed',
        radius: '12px',
        background: 'red;}body{display:none',
        font: 'url(x)',
      }),
    ).toEqual({ '--ag-accent': '#7c3aed', '--ag-radius': '12px' })
  })

  it('refuses javascript: links', async () => {
    // Act
    const { container } = await render(
      <AuthUIProvider client={fakeClient()}>
        <NavLink href={SCRIPT_URL} label="bad" />
        <NavLink href="//evil.com" label="bad2" />
        <NavLink href="/sign-up" label="good" />
      </AuthUIProvider>,
    )
    // Assert
    expect([...container.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['good'])
  })

  it('explains when a screen is outside the provider', async () => {
    // Arrange
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    // Act and Assert
    await expect(render(<Lonely />)).rejects.toThrow('inside <AuthUIProvider>')
  })
})
