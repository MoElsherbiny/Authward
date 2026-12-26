import { describe, expect, it } from 'vitest'
import {
  authUIValue,
  authwardStyles,
  droppedThemeValues,
  safeLinkHref,
  settingsKey,
  themeStyle,
} from '../src'
import { fakeClient } from './fake-client'

const SCRIPT_URL = ['javascript', 'alert(1)'].join(':')

describe('theme', () => {
  it('keeps only safe theme values', () => {
    // Act
    const style = themeStyle({
      accent: '#7c3aed',
      radius: '12px',
      background: 'red;}body{display:none',
      font: 'url(x)',
      border: 'expression(alert(1))',
    })
    // Assert
    expect(style).toEqual({ '--ag-accent': '#7c3aed', '--ag-radius': '12px' })
  })

  it('gives an empty style with no theme', () => {
    expect(themeStyle()).toEqual({})
  })

  it('ships light, dark, right-to-left friendly and reduced-motion rules', () => {
    expect(authwardStyles).toContain('[data-theme="dark"]')
    expect(authwardStyles).toContain('prefers-reduced-motion')
    expect(authwardStyles).toContain('inline-size')
  })
})

describe('safeLinkHref', () => {
  it.each(['/sign-up', 'https://example.com/a', '?step=2', '#top', 'HTTP://example.com'])(
    'keeps %s',
    (href) => {
      expect(safeLinkHref(href)).toBe(href)
    },
  )

  it.each([
    SCRIPT_URL,
    '//evil.com',
    '/\\evil.com',
    '/\t/evil.com',
    '/\n/evil.com',
    'https://example.com/\r\nSet-Cookie: a=1',
    '/\u0000sign-in',
    '/sign-in\u007f',
    '/sign-in\u001f',
    'data:text/html,x',
    'mailto:a@b.c',
    '',
    undefined,
  ])('drops %s', (href) => {
    expect(safeLinkHref(href)).toBeUndefined()
  })
})

describe('light and dark themes', () => {
  it('keeps separate values apart, so a white background never reaches dark mode', () => {
    // Act
    const style = themeStyle({
      accent: '#7c3aed',
      background: '#fafafa',
      dark: { background: '#101014' },
    })
    // Assert
    expect(style).toEqual({
      '--ag-accent': '#7c3aed',
      '--ag-light-bg': '#fafafa',
      '--ag-dark-bg': '#101014',
    })
    expect(authwardStyles).toContain('--ag-bg:var(--ag-light-bg,#fff)')
    expect(authwardStyles).toContain('--ag-bg:var(--ag-dark-bg,#0a0a0a)')
  })

  it('takes alpha slashes and quoted fonts, and names what it drops', () => {
    // Arrange
    const theme = {
      accent: 'oklch(0.6 0.2 250 / 80%)',
      font: '"Inter Variable", sans-serif',
      ring: 'red/**/blue',
      dark: { accent: "it's" },
    }
    // Act
    const style = themeStyle(theme)
    // Assert
    expect(style['--ag-light-accent']).toBe('oklch(0.6 0.2 250 / 80%)')
    expect(style['--ag-font']).toBe('"Inter Variable", sans-serif')
    expect(droppedThemeValues(theme)).toEqual(['ring', 'dark.accent'])
  })
})

describe('authUIValue', () => {
  it('adds your class names to ours and drops an unsafe logo', () => {
    // Act
    const ui = authUIValue({
      client: fakeClient(),
      features: { minPasswordLength: 12 },
      appearance: {
        elements: { button: ' rounded-full ' },
        logo: { src: SCRIPT_URL, alt: 'Acme' },
      },
    })
    // Assert
    expect([ui.cx('button'), ui.cx('card')]).toEqual(['ag-button rounded-full', 'ag-card'])
    expect(ui.logo).toBeNull()
    expect(ui.minPasswordLength).toBe(12)
  })

  it('keeps one step-up gate per client, so a redraw loses no call on hold', () => {
    // Arrange
    const client = fakeClient()
    // Act
    const [first, second] = [authUIValue({ client }), authUIValue({ client })]
    // Assert
    expect(first.stepUp).toBe(second.stepUp)
    expect(settingsKey(['a'], undefined)).toBe(settingsKey(['a'], null))
  })
})
