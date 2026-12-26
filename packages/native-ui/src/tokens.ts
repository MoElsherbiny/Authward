import { type Theme, type ThemeInput, themeStyle } from '@authward/ui-core'

/** The resolved colors and shape one screen draws with. */
export interface Tokens {
  readonly background: string
  readonly foreground: string
  readonly muted: string
  readonly border: string
  readonly inputBackground: string
  readonly inputBorder: string
  readonly accent: string
  readonly accentForeground: string
  readonly danger: string
  readonly dangerForeground: string
  readonly success: string
  readonly ring: string
  readonly radius: number
  /** The font for all text, such as `Cairo_400Regular`. Unset uses the system font. */
  readonly fontFamily?: string
}

/** The light palette. The same values as the web stylesheet in `@authward/ui-core`. */
export const LIGHT: Tokens = {
  background: '#fff',
  foreground: '#171717',
  muted: '#666',
  border: '#e6e6e6',
  inputBackground: '#fff',
  inputBorder: '#8f8f8f',
  accent: '#171717',
  accentForeground: '#fff',
  danger: '#c62828',
  dangerForeground: '#fff',
  success: '#1b7f3b',
  ring: '#2563eb',
  radius: 6,
}

/** The dark palette, matching the web stylesheet's dark theme. */
export const DARK: Tokens = {
  background: '#0a0a0a',
  foreground: '#ededed',
  muted: '#a1a1a1',
  border: '#2e2e2e',
  inputBackground: '#111',
  inputBorder: '#6b6b6b',
  accent: '#ededed',
  accentForeground: '#0a0a0a',
  danger: '#ff6b6b',
  dangerForeground: '#0a0a0a',
  success: '#4ade80',
  ring: '#60a5fa',
  radius: 6,
}

const COLOR_KEYS = [
  'background',
  'foreground',
  'muted',
  'border',
  'inputBackground',
  'inputBorder',
  'accent',
  'accentForeground',
  'danger',
  'dangerForeground',
  'success',
  'ring',
] as const

/**
 * The first family of a CSS font list, as React Native takes one name. Anything that isn't
 * a plain font name is dropped.
 */
export function fontFamilyOf(font: string | undefined): string | undefined {
  const first = font
    ?.split(',')[0]
    ?.trim()
    .replace(/^["']|["']$/g, '')
  return first && /^[A-Za-z0-9 _-]{1,64}$/.test(first) ? first : undefined
}

/**
 * Lays a theme over a palette, with the values of its `scheme` winning over shared ones. Every value goes through the same filter as the web
 * screens, so a theme read from untrusted settings can't smuggle anything in, and a radius
 * must be a plain number of pixels.
 */
export function resolveTokens(
  base: Tokens,
  input: ThemeInput = {},
  scheme: 'light' | 'dark' = 'light',
): Tokens {
  const own = Object.entries(input[scheme] ?? {}).filter(([, value]) => value !== undefined)
  const { light: _light, dark: _dark, ...shared } = input
  const theme: Theme = { ...shared, ...Object.fromEntries(own) }
  const allowed = themeStyle(theme)
  const kept = new Set(Object.values(allowed))
  const next: Record<string, string | number> = { ...base }
  for (const key of COLOR_KEYS) {
    const value = theme[key]
    if (value && kept.has(value)) next[key] = value
  }
  const radius = /^(\d{1,2})(px)?$/.exec(theme.radius ?? '')
  if (radius) next.radius = Number(radius[1])
  const family = fontFamilyOf(theme.font)
  if (family) next.fontFamily = family
  return next as unknown as Tokens
}
