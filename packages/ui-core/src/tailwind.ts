import type { Theme } from './theme'

/** Tailwind names for every `--ag-*` color, so `bg-ag-bg` or `text-ag-muted` follow the theme. */
const COLORS = {
  bg: 'var(--ag-bg)',
  fg: 'var(--ag-fg)',
  muted: 'var(--ag-muted)',
  border: 'var(--ag-border)',
  'input-bg': 'var(--ag-input-bg)',
  'input-border': 'var(--ag-input-border)',
  accent: 'var(--ag-accent)',
  'accent-fg': 'var(--ag-accent-fg)',
  danger: 'var(--ag-danger)',
  'danger-fg': 'var(--ag-danger-fg)',
  success: 'var(--ag-success)',
  ring: 'var(--ag-ring)',
} as const

/** The shape of {@link authwardTailwindPreset}, a plain Tailwind 3 preset object. */
export interface TailwindPreset {
  readonly theme: {
    readonly extend: {
      readonly colors: { readonly ag: Readonly<Record<keyof typeof COLORS, string>> }
      readonly borderRadius: { readonly ag: string }
      readonly fontFamily: { readonly ag: readonly string[] }
    }
  }
}

/**
 * A Tailwind 3 preset: add it to `presets` in `tailwind.config` to get `bg-ag-bg`,
 * `border-ag-border`, `rounded-ag` and `font-ag`, all following the Authward theme.
 * On Tailwind 4, import `@authward/ui-core/tailwind.css` instead.
 */
export const authwardTailwindPreset: TailwindPreset = {
  theme: {
    extend: {
      colors: { ag: COLORS },
      borderRadius: { ag: 'var(--ag-radius)' },
      fontFamily: { ag: ['var(--ag-font)'] },
    },
  },
}

/** The same names for Tailwind 4, as the text of `@authward/ui-core/tailwind.css`. */
export const authwardTailwindCss: string = `@theme inline {\n${Object.entries(COLORS)
  .map(([name, value]) => `  --color-ag-${name}: ${value};`)
  .join('\n')}\n  --radius-ag: var(--ag-radius);\n  --font-ag: var(--ag-font);\n}\n`

/**
 * A theme that takes its colors from shadcn/ui's CSS variables, so the screens match an app
 * that already uses shadcn/ui. Pass it as `theme`, and spread your own values after it.
 */
export const shadcnTheme: Theme = {
  background: 'var(--card, var(--background))',
  foreground: 'var(--card-foreground, var(--foreground))',
  muted: 'var(--muted-foreground)',
  border: 'var(--border)',
  inputBackground: 'var(--background)',
  inputBorder: 'var(--muted-foreground)',
  accent: 'var(--primary)',
  accentForeground: 'var(--primary-foreground)',
  danger: 'var(--destructive)',
  dangerForeground: 'var(--destructive-foreground, #fff)',
  ring: 'var(--ring)',
  radius: 'var(--radius)',
}
