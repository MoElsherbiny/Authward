import { describe, expect, it } from 'vitest'
import { authwardStyles, passwordIcons } from '../src'

describe('built-in stylesheet', () => {
  it('loads nothing from outside the page', () => {
    // Act
    const css = authwardStyles
    // Assert
    expect(css).not.toMatch(/url\(|@import|expression\(/i)
  })

  it('shows a focus ring on every control and keeps it in forced colors', () => {
    // Act
    const css = authwardStyles
    // Assert
    for (const selector of [
      '.ag-input:focus',
      '.ag-button:focus-visible',
      '.ag-link:focus-visible',
      '.ag-input-action:focus-visible',
    ]) {
      expect(css).toContain(selector)
    }
    expect(css).toContain('@media (forced-colors:active)')
  })

  it('uses Cairo first, with system fonts behind it for Latin and Arabic', () => {
    // Assert
    expect(authwardStyles).toMatch(
      /--ag-font:var\(--ag-light-font,Cairo,"Cairo Variable",system-ui,[^;]*"Noto Sans Arabic"/,
    )
  })

  it('keeps a picture next to its name in list rows', () => {
    // Assert
    expect(authwardStyles).toContain('.ag-label>.ag-row{justify-content:flex-start')
  })

  it('stops motion when the device asks for less', () => {
    // Assert
    expect(authwardStyles).toContain('@media (prefers-reduced-motion:reduce)')
  })

  it('draws the password icons from plain path data', () => {
    // Act
    const paths = [...passwordIcons.show, ...passwordIcons.hide]
    // Assert
    for (const d of paths) expect(d).toMatch(/^[MmLlHhVvCcSsQqTtAaZz0-9 .,-]+$/)
    expect(passwordIcons.hide.length).toBeGreaterThan(passwordIcons.show.length)
  })
})
