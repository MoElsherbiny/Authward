// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { cookieNames, failureMessage, mountDevtools, sections } from '../src/panel'
import type { DevtoolsState } from '../src/types'

const STATE: DevtoolsState = {
  user: { id: 'u1', name: 'Ada', email: 'ada@example.com', emailVerified: true },
  session: {
    id: 's1',
    createdAt: '2026-12-23T08:00:00.000Z',
    expiresAt: '2026-12-30T08:00:00.000Z',
    ipAddress: '203.0.113.7',
    userAgent: '<img src=x onerror=alert(1)>',
  },
  plugins: ['two-factor', 'devtools'],
  settings: {
    basePath: '/api/auth',
    baseURL: null,
    rateLimit: true,
    cookiePrefix: 'authward',
    secureCookies: null,
  },
  events: [
    { type: 'sign-in.succeeded', at: '2026-12-23T08:00:00.000Z', ipAddress: null, userAgent: null },
  ],
}

function respond(status: number, body?: unknown): typeof fetch {
  return async () => new Response(body === undefined ? null : JSON.stringify(body), { status })
}

function text(): string {
  const host = document.querySelector('[data-authward-devtools]')
  return host?.shadowRoot?.textContent ?? ''
}

afterEach(() => document.body.replaceChildren())

describe('devtools panel', () => {
  it('lists only Authward cookie names, never values', () => {
    // Arrange
    const cookie = 'theme=dark; authward.last_method=email; __Secure-authward.x=1; other=2'

    // Act
    const names = cookieNames(cookie, 'authward')

    // Assert
    expect(names).toEqual(['authward.last_method', '__Secure-authward.x'])
  })

  it('builds sections for session, cookies, plugins, settings and events', () => {
    // Arrange
    const cookies = ['authward.last_method']

    // Act
    const list = sections(STATE, cookies)

    // Assert
    expect(list.map((section) => section.title)).toEqual([
      'Session',
      'Cookies',
      'Plugins',
      'Settings',
      'Recent events',
    ])
    expect(list[2]?.rows.map((row) => row.value)).toEqual(['two-factor', 'devtools'])
  })

  it('opens, loads the state and shows outside text as text', async () => {
    // Arrange
    const panel = mountDevtools({ fetch: respond(200, STATE) })

    // Act
    await panel.open()

    // Assert
    expect(text()).toContain('ada@example.com (verified)')
    expect(text()).toContain('sign-in.succeeded')
    expect(text()).toContain('<img src=x onerror=alert(1)>')
    const shadow = document.querySelector('[data-authward-devtools]')?.shadowRoot
    expect(shadow?.querySelector('img')).toBeNull()
  })

  it('explains a missing session and a server without devtools', async () => {
    // Arrange
    const signedOut = mountDevtools({ fetch: respond(401) })

    // Act
    await signedOut.open()

    // Assert
    expect(text()).toContain('Sign in to see your session.')
    expect(failureMessage(404)).toContain('Devtools are off on the server')
  })

  it('closes on Escape and removes itself on unmount', async () => {
    // Arrange
    const panel = mountDevtools({ fetch: respond(200, STATE) })
    await panel.open()
    const shadow = document.querySelector('[data-authward-devtools]')?.shadowRoot
    const dialog = shadow?.querySelector<HTMLElement>('.panel')

    // Act
    dialog?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    const hidden = dialog?.hidden
    panel.unmount()

    // Assert
    expect(hidden).toBe(true)
    expect(document.querySelector('[data-authward-devtools]')).toBeNull()
  })

  it('moves focus into the panel on open, closes on Escape from shadow/host, and returns focus to toggle', async () => {
    // Arrange
    const panel = mountDevtools({ fetch: respond(200, STATE) })
    const host = document.querySelector<HTMLElement>('[data-authward-devtools]')
    const shadow = host?.shadowRoot
    const dialog = shadow?.querySelector<HTMLElement>('.panel')
    const toggle = shadow?.querySelector<HTMLButtonElement>('.toggle')

    // Act: open should focus an element inside the dialog immediately
    await panel.open()
    const focusedOnOpen = shadow?.activeElement

    // Assert focus moved into panel and ARIA attributes are valid
    expect(focusedOnOpen).not.toBeNull()
    expect(dialog?.contains(focusedOnOpen ?? null)).toBe(true)
    expect(dialog?.getAttribute('role')).toBe('dialog')
    expect(dialog?.getAttribute('aria-label')).toBe('Authward devtools')
    expect(toggle?.getAttribute('aria-expanded')).toBe('true')
    expect(toggle?.getAttribute('aria-controls')).toBe('authward-devtools')

    // Act: pressing Escape on focused element closes dialog and restores focus to toggle
    focusedOnOpen?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }),
    )
    expect(dialog?.hidden).toBe(true)
    expect(toggle?.getAttribute('aria-expanded')).toBe('false')
    expect(shadow?.activeElement).toBe(toggle)

    // Act: reopen and press Escape on host/toggle
    await panel.open()
    toggle?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }),
    )
    expect(dialog?.hidden).toBe(true)
    expect(shadow?.activeElement).toBe(toggle)
    panel.unmount()
  })

  it('strips trailing slashes from baseURL so requests never contain double slashes', async () => {
    const requested: string[] = []
    const fetcher: typeof fetch = async (input) => {
      requested.push(String(input))
      return new Response(JSON.stringify(STATE), { status: 200 })
    }
    const panel = mountDevtools({
      baseURL: 'https://api.example.com///',
      fetch: fetcher,
    })

    await panel.open()
    panel.unmount()

    expect(requested).toEqual(['https://api.example.com/api/auth/devtools/state'])
  })
})
