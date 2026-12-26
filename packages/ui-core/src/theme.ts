import { safeLinkHref } from './link'

/** Colors and shapes the screens use. Every value maps to a `--ag-*` CSS variable. */
export interface Theme {
  readonly background?: string | undefined
  readonly foreground?: string | undefined
  readonly muted?: string | undefined
  readonly border?: string | undefined
  readonly inputBackground?: string | undefined
  readonly accent?: string | undefined
  readonly accentForeground?: string | undefined
  readonly danger?: string | undefined
  /** Text on the red "delete" button. */
  readonly dangerForeground?: string | undefined
  /** Input outlines. Keep at least 3:1 against `inputBackground` so fields stay visible. */
  readonly inputBorder?: string | undefined
  readonly success?: string | undefined
  readonly ring?: string | undefined
  readonly radius?: string | undefined
  readonly font?: string | undefined
}

/** A theme for both color schemes, with values of their own for light and dark. */
export interface ThemeInput extends Theme {
  /** Wins over the shared values in light mode. */
  readonly light?: Theme | undefined
  /** Wins over the shared values in dark mode. */
  readonly dark?: Theme | undefined
}

const NAMES: Readonly<Record<keyof Theme, string>> = {
  background: 'bg',
  foreground: 'fg',
  muted: 'muted',
  border: 'border',
  inputBackground: 'input-bg',
  accent: 'accent',
  accentForeground: 'accent-fg',
  danger: 'danger',
  dangerForeground: 'danger-fg',
  inputBorder: 'input-border',
  success: 'success',
  ring: 'ring',
  radius: 'radius',
  font: 'font',
}
const KEYS = Object.keys(NAMES) as (keyof Theme)[]

const SAFE = /^[#(),.%\w\s/"'+*-]{1,200}$/
const RISKY = /url\s*\(|image(-set)?\s*\(|src\s*\(|expression|\/\*|\*\/|\/\//i
const paired = (value: string, quote: string): boolean => value.split(quote).length % 2 === 1

/** Plain CSS values only: nothing that ends the declaration, loads a file or opens a comment. */
function isSafe(value: string): boolean {
  return SAFE.test(value) && !RISKY.test(value) && paired(value, '"') && paired(value, "'")
}

/**
 * Turns a theme into inline CSS variables. A value with characters CSS could be tricked with,
 * such as `;`, `{` or `url(`, is dropped: see {@link droppedThemeValues}.
 */
export function themeStyle(theme: ThemeInput = {}): Record<string, string> {
  const style: Record<string, string> = {}
  const add = (name: string, value: string | undefined): void => {
    if (value && isSafe(value)) style[name] = value
  }
  const { light = {}, dark = {} } = theme
  for (const key of KEYS) {
    const name = NAMES[key]
    if (light[key] === undefined && dark[key] === undefined) add(`--ag-${name}`, theme[key])
    else {
      add(`--ag-light-${name}`, light[key] ?? theme[key])
      add(`--ag-dark-${name}`, dark[key] ?? theme[key])
    }
  }
  return style
}

/**
 * The theme values that are not used because they are not safe CSS, such as `dark.accent`. The
 * providers put them in a `data-theme-dropped` attribute, so a mistake shows in the inspector.
 */
export function droppedThemeValues(theme: ThemeInput = {}): readonly string[] {
  const unsafe = (values: Theme | undefined, prefix: string): string[] =>
    KEYS.filter((key) => {
      const value = values?.[key]
      return value !== undefined && !isSafe(value)
    }).map((key) => `${prefix}${key}`)
  return [...unsafe(theme, ''), ...unsafe(theme.light, 'light.'), ...unsafe(theme.dark, 'dark.')]
}

const ELEMENTS = {
  card: 'ag-card',
  logo: 'ag-logo',
  title: 'ag-title',
  subtitle: 'ag-subtitle',
  form: 'ag-form',
  field: 'ag-field',
  label: 'ag-label',
  input: 'ag-input',
  hint: 'ag-hint',
  error: 'ag-error',
  alert: 'ag-alert',
  button: 'ag-button',
  link: 'ag-link',
  divider: 'ag-divider',
  dialog: 'ag-dialog',
} as const

/** The parts of a screen that take your own class names. */
export type UiElement = keyof typeof ELEMENTS

/** Your logo, above the title of every sign-in card. */
export interface Logo {
  /** An `https` address or a path on your site. */
  readonly src: string
  readonly alt: string
}

/** How the screens look beyond the theme's colors. */
export interface Appearance {
  /** Extra class names, such as `{ button: 'rounded-full', card: 'shadow-none' }`. */
  readonly elements?: Partial<Readonly<Record<UiElement, string>>> | undefined
  readonly logo?: Logo | undefined
}

/** The class names of one element: ours, then yours. */
export function elementClass(element: UiElement, appearance: Appearance | undefined): string {
  const extra = appearance?.elements?.[element]?.trim()
  return extra ? `${ELEMENTS[element]} ${extra}` : ELEMENTS[element]
}

/** A logo whose address was checked. */
export interface SafeLogo {
  readonly src: string
  readonly alt: string
}

/** Keeps a logo only when its address is `https` or a path on this site. */
export function safeLogoImage(logo: Logo | undefined): SafeLogo | null {
  const src = safeLinkHref(logo?.src)
  return logo && src && /^(\/|https:)/i.test(src) ? { src, alt: logo.alt } : null
}

export { safeLinkHref } from './link'
export { authwardStyles } from './styles'
