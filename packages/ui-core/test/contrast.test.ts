import { describe, expect, it } from 'vitest'
import { authwardStyles } from '../src'

type Palette = Readonly<Record<string, string>>

/** Reads the `--ag-*` colors from one rule of the stylesheet. */
function palette(selector: string): Palette {
  const start = authwardStyles.indexOf(`${selector}{`)
  const body = authwardStyles.slice(start, authwardStyles.indexOf('}', start))
  return Object.fromEntries(
    [...body.matchAll(/--ag-([\w-]+):var\(--ag-(?:light|dark)-[\w-]+,(#[0-9a-f]{3,6})\)/gi)].map(
      (m) => [m[1], m[2]],
    ),
  )
}

function channel(hex: string, index: number): number {
  const full = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1)
  const value = Number.parseInt(full.slice(index * 2, index * 2 + 2), 16) / 255
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

function luminance(hex: string): number {
  return 0.2126 * channel(hex, 0) + 0.7152 * channel(hex, 1) + 0.0722 * channel(hex, 2)
}

/** The WCAG contrast ratio between two colors. */
function contrast(a: string | undefined, b: string | undefined): number {
  if (!a || !b) throw new TypeError(`missing color ${a} ${b}`)
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** Text pairs need 4.5:1 (WCAG 1.4.3); outlines that show where a field is need 3:1 (1.4.11). */
const PAIRS = [
  ['fg', 'bg', 4.5],
  ['muted', 'bg', 4.5],
  ['fg', 'input-bg', 4.5],
  ['muted', 'input-bg', 4.5],
  ['accent-fg', 'accent', 4.5],
  ['danger', 'bg', 4.5],
  ['danger-fg', 'danger', 4.5],
  ['success', 'bg', 4.5],
  ['fg', 'border', 4.5],
  ['input-border', 'input-bg', 3],
  ['danger', 'input-bg', 3],
  ['ring', 'bg', 3],
] as const

const THEMES = [
  ['light', '.ag-root'],
  ['dark', '.ag-root[data-theme="dark"]'],
] as const

describe('built-in colors meet WCAG AA', () => {
  for (const [theme, selector] of THEMES) {
    it.each(PAIRS)(`${theme}: %s on %s is at least %s:1`, (front, back, minimum) => {
      // Arrange
      const light = palette('.ag-root')
      const colors = { ...light, ...palette(selector) }
      // Act
      const ratio = contrast(colors[front], colors[back])
      // Assert
      expect(ratio).toBeGreaterThanOrEqual(minimum)
    })
  }

  it('the system dark theme uses exactly the dark colors', () => {
    // Arrange
    const dark = palette('.ag-root[data-theme="dark"]')
    // Act
    const system = palette('.ag-root[data-theme="system"]')
    // Assert
    expect(system).toEqual(dark)
  })

  it('works the ratio out the WCAG way', () => {
    // Arrange, Act
    const ratio = contrast('#000', '#fff')
    // Assert
    expect(ratio).toBeCloseTo(21, 5)
  })
})
