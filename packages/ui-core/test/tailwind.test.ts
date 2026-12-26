import { describe, expect, it } from 'vitest'
import {
  authwardStyles,
  authwardTailwindCss,
  authwardTailwindPreset,
  shadcnTheme,
  themeStyle,
} from '../src/index'
import file from '../tailwind.css?raw'

describe('tailwind', () => {
  it('ships a tailwind.css file that matches the exported text', () => {
    // Arrange
    const shipped = file

    // Act
    const same = shipped.replace(/\r\n/g, '\n') === authwardTailwindCss

    // Assert
    expect(same).toBe(true)
    expect(shipped).toContain('--color-ag-accent: var(--ag-accent);')
  })

  it('points every Tailwind name at a variable the stylesheet defines', () => {
    // Arrange
    const { colors, borderRadius, fontFamily } = authwardTailwindPreset.theme.extend
    const values = [...Object.values(colors.ag), borderRadius.ag, ...fontFamily.ag]

    // Act
    const names = values.map((value) => /^var\((--ag-[a-z-]+)\)$/.exec(value)?.[1])

    // Assert
    for (const name of names) {
      expect(name).toBeDefined()
      expect(authwardStyles).toContain(`${name}:`)
    }
  })

  it('keeps every shadcn/ui value through the theme filter', () => {
    // Arrange
    const keys = Object.keys(shadcnTheme)

    // Act
    const style = themeStyle(shadcnTheme)

    // Assert
    expect(Object.keys(style)).toHaveLength(keys.length)
    expect(style['--ag-accent']).toBe('var(--primary)')
    expect(style['--ag-danger-fg']).toBe('var(--destructive-foreground, #fff)')
  })
})
