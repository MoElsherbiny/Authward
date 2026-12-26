import { createComponent, provideZonelessChangeDetection } from '@angular/core'
import { createApplication } from '@angular/platform-browser'
import { authwardStyles, defineUiLocale } from '@authward/ui-core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ui } from './lib'
import { button, byLabel, click, fakeClient, render, submit, type } from './render'

const { NavLink, SignIn } = ui

afterEach(() => {
  document.body.innerHTML = ''
})

describe('SignIn (Angular)', () => {
  it('links every input to its label and announces errors', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(SignIn, {}, { client })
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

  it('signs in and emits signedIn', async () => {
    // Arrange
    const client = fakeClient()
    const signedIn = vi.fn()
    const { container } = await render(SignIn, { signedIn }, { client, callbackURL: '/app' })
    // Act
    await type(byLabel(container, 'Email'), 'ada@example.com')
    await type(byLabel(container, 'Password'), 'secret pass')
    await submit(container)
    // Assert
    expect(signedIn).toHaveBeenCalledOnce()
    expect(client.requests[0]?.body).toEqual({
      email: 'ada@example.com',
      password: 'secret pass',
      callbackURL: '/app',
    })
    expect(container.querySelector('h2')?.textContent).toBe('You’re signed in')
  })

  it('shows the two-factor step, focuses the code and switches methods', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/sign-in/email', {
      data: { challenge: 'totp', methods: ['totp', 'backup-code'] },
      error: null,
    })
    const { container } = await render(SignIn, {}, { client })
    await type(byLabel(container, 'Email'), 'ada@example.com')
    await type(byLabel(container, 'Password'), 'secret pass')
    // Act
    await submit(container)
    const heading = container.querySelector('h2')?.textContent
    const code = byLabel(container, 'Authenticator app')
    const focused = document.activeElement
    await click(container.querySelector('input[type="checkbox"]'))
    await click(button(container, 'Backup code'))
    // Assert
    expect(heading).toBe('Two-step verification')
    expect(focused?.tagName).toMatch(/H2|INPUT/)
    expect(code?.getAttribute('autocomplete')).toBe('one-time-code')
    expect(byLabel(container, 'Backup code')).not.toBeNull()
  })

  it('sends the code with trust-device when asked', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/sign-in/email', { data: { challenge: 'email-otp' }, error: null })
    const { container } = await render(SignIn, {}, { client })
    await type(byLabel(container, 'Email'), 'ada@example.com')
    await type(byLabel(container, 'Password'), 'secret pass')
    await submit(container)
    // Act
    await click(button(container, 'Send again'))
    await type(container.querySelector('input.ag-code'), '123456')
    await click(container.querySelector('input[type="checkbox"]'))
    await submit(container)
    // Assert
    const paths = client.requests.map((request) => request.path)
    expect(paths.length).toBeGreaterThanOrEqual(3)
    expect(JSON.stringify(client.requests.at(-1)?.body)).toContain('123456')
    expect(JSON.stringify(client.requests.at(-1)?.body)).toContain('true')
  })

  it('toggles password visibility with a pressed state', async () => {
    // Arrange
    const { container } = await render(SignIn, {}, { client: fakeClient() })
    const toggle = button(container, 'Show password')
    // Act
    await click(toggle)
    // Assert
    expect(byLabel(container, 'Password')?.type).toBe('text')
    expect(toggle?.getAttribute('aria-pressed')).toBe('true')
  })
})

describe('AuthUIProvider (Angular)', () => {
  it('renders Arabic right to left in the dark theme', async () => {
    // Act
    const { container } = await render(
      SignIn,
      {},
      { client: fakeClient(), locale: 'ar-EG', colorScheme: 'dark', theme: { accent: '#7c3aed' } },
    )
    // Assert
    const root = container.querySelector<HTMLElement>('.ag-root')
    expect(root?.getAttribute('dir')).toBe('rtl')
    expect(root?.getAttribute('lang')).toBe('ar')
    expect(root?.getAttribute('data-theme')).toBe('dark')
    expect(root?.style.getPropertyValue('--ag-accent')).toBe('#7c3aed')
    expect(byLabel(container, 'البريد الإلكتروني')).not.toBeNull()
  })

  it('renders wording as text, never as HTML, and can leave the stylesheet out', async () => {
    // Arrange
    const evil = defineUiLocale({
      code: 'xx',
      messages: { 'titles.signIn': '<img src=x onerror=alert(1)>' },
    })
    // Act
    const { container } = await render(
      SignIn,
      {},
      { client: fakeClient(), locale: evil, unstyled: true },
    )
    // Assert
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('h2')?.textContent).toBe('<img src=x onerror=alert(1)>')
    expect(container.querySelector('style')).toBeNull()
  })

  it('puts the CSP nonce on the stylesheet', async () => {
    // Act
    const { container } = await render(SignIn, {}, { client: fakeClient(), nonce: 'abc123' })
    // Assert
    expect(container.querySelector('style')?.getAttribute('nonce')).toBe('abc123')
  })

  it('fills the stylesheet with the shared styles', async () => {
    // Act
    const { container } = await render(SignIn, {}, { client: fakeClient() })
    // Assert
    expect(container.querySelector('style')?.textContent).toBe(authwardStyles)
  })

  it('refuses javascript: and protocol-relative links', async () => {
    // Arrange
    const hrefs = [['javascript', 'alert(1)'].join(':'), '//evil.com', '/sign-up']
    const found: string[] = []
    // Act
    for (const href of hrefs) {
      const { container } = await render(NavLink, { href, label: href }, { client: fakeClient() })
      found.push(...[...container.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? ''))
    }
    // Assert
    expect(found).toEqual(['/sign-up'])
  })

  it('explains when a screen is outside the provider', async () => {
    // Arrange
    const app = await createApplication({ providers: [provideZonelessChangeDetection()] })
    // Act and Assert
    expect(() =>
      createComponent(SignIn, {
        environmentInjector: app.injector,
        hostElement: document.createElement('div'),
      }),
    ).toThrow('inside <ag-auth-ui-provider>')
  })
})
