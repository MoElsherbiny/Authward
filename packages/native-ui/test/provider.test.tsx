import { authwardStyles, defineUiLocale } from '@authward/ui-core'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SignIn, UserButton } from '../src'
import { DARK, fontFamilyOf, LIGHT, resolveTokens } from '../src/tokens'
import { button, byLabel, fakeClient, press, render } from './render'

afterEach(() => {
  document.body.innerHTML = ''
})

const ada = { name: 'Ada Lovelace', email: 'ada@a.test' }

describe('AuthUIProvider (React Native)', () => {
  it('lays Arabic out right to left', async () => {
    // Act
    const { container } = await render(<SignIn />, { client: fakeClient(), locale: 'ar-EG' })
    // Assert
    const root = container.firstElementChild as HTMLElement | null
    expect(root?.style.direction).toBe('rtl')
    expect(byLabel(container, 'البريد الإلكتروني')).not.toBeNull()
  })

  it('renders wording as text, never as markup', async () => {
    // Arrange
    const evil = defineUiLocale({
      code: 'xx',
      messages: { 'titles.signIn': '<img src=x onerror=alert(1)>' },
    })
    // Act
    const { container } = await render(<SignIn />, { client: fakeClient(), locale: evil })
    // Assert
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('h2')?.textContent).toBe('<img src=x onerror=alert(1)>')
  })

  it('hides links it can not open safely', async () => {
    // Arrange
    const links = { signUp: 'javascript:alert(1)', forgotPassword: '//evil.test/x' }
    // Act
    const inApp = await render(<SignIn />, { client: fakeClient(), links, onNavigate: vi.fn() })
    const relative = await render(<SignIn />, { client: fakeClient(), links: { signUp: '/up' } })
    // Assert
    expect(inApp.container.querySelector('[role="link"]')).toBeNull()
    expect(relative.container.querySelector('[role="link"]')).toBeNull()
  })

  it('opens a safe link through onNavigate', async () => {
    // Arrange
    const onNavigate = vi.fn()
    const { container } = await render(<SignIn />, {
      client: fakeClient(),
      links: { signUp: '/sign-up' },
      onNavigate,
    })
    // Act
    await press(container.querySelector('[role="link"]'))
    // Assert
    expect(onNavigate).toHaveBeenCalledWith('/sign-up')
  })

  it('refuses to render outside the provider', () => {
    // Act
    const draw = (): string => renderToStaticMarkup(<SignIn />)
    // Assert
    expect(draw).toThrow('Authward screens must be inside <AuthUIProvider>.')
  })
})

describe('tokens (React Native)', () => {
  it('uses the same colors as the web stylesheet', () => {
    // Act
    const colors = [...Object.values(LIGHT), ...Object.values(DARK)].filter(
      (value): value is string => typeof value === 'string',
    )
    // Assert
    for (const color of colors) expect(authwardStyles).toContain(color)
  })

  it('keeps safe theme values and drops anything that could smuggle style in', () => {
    // Act
    const tokens = resolveTokens(LIGHT, {
      accent: '#7c3aed',
      danger: 'red; background: url(https://evil.test)',
      radius: '12px',
    })
    const odd = resolveTokens(DARK, { radius: 'calc(1px + 1px)' })
    // Assert
    expect(tokens.accent).toBe('#7c3aed')
    expect(tokens.danger).toBe(LIGHT.danger)
    expect(tokens.radius).toBe(12)
    expect(odd).toEqual(DARK)
  })

  it('takes one plain font name from the theme and drops anything else', () => {
    // Act
    const cairo = resolveTokens(LIGHT, { font: '"Cairo_400Regular", system-ui' })
    const odd = resolveTokens(LIGHT, { font: 'Cairo;color:red' })
    // Assert
    expect(cairo.fontFamily).toBe('Cairo_400Regular')
    expect(fontFamilyOf('Cairo;color:red')).toBeUndefined()
    expect(odd.fontFamily).toBeUndefined()
  })
})

describe('UserButton (React Native)', () => {
  it('opens the account panel, offers settings and signs out', async () => {
    // Arrange
    const client = fakeClient()
    const onSignOut = vi.fn()
    const onNavigate = vi.fn()
    const { container } = await render(
      <UserButton user={ada} settingsURL="/account" onSignOut={onSignOut} />,
      { client, onNavigate },
    )
    const trigger = container.querySelector('[aria-expanded]')
    // Act
    await press(trigger)
    const panel = container.textContent
    await press(container.querySelector('[role="link"]'))
    await press(button(container, 'Sign out'))
    // Assert
    expect(trigger?.getAttribute('aria-label')).toBe('Account menu for Ada Lovelace')
    expect(trigger?.getAttribute('aria-expanded')).toBe('true')
    expect(panel).toContain('Signed in as ada@a.test')
    expect(onNavigate).toHaveBeenCalledWith('/account')
    expect(client.requests[0]?.path).toBe('/sign-out')
    expect(onSignOut).toHaveBeenCalledOnce()
  })

  it('shows initials for an unsafe picture and drops a settings link with no safe way to open it', async () => {
    // Act
    const { container } = await render(
      <UserButton user={{ ...ada, image: 'javascript:alert(1)' }} settingsURL="/account" />,
      { client: fakeClient() },
    )
    await press(container.querySelector('[aria-expanded]'))
    // Assert
    expect(container.querySelector('[aria-expanded]')?.textContent).toBe('AL')
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('[role="link"]')).toBeNull()
  })

  it('shows a safe https picture', async () => {
    // Act
    const { container } = await render(
      <UserButton user={{ ...ada, image: 'https://cdn.test/a.png' }} />,
      { client: fakeClient() },
    )
    // Assert
    expect(container.innerHTML).toContain('https://cdn.test/a.png')
    expect(container.querySelector('[aria-expanded]')?.textContent).toBe('')
  })
})
