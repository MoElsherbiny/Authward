import { StyleSheet, type TextStyle } from 'react-native'
import type { StyleName, StyleOverrides } from './style-names'
import type { Tokens } from './tokens'

/** The screens' styles for one palette: 40-point targets, 8-point spacing, logical sides. */
export function makeStyles(
  c: Tokens,
  overrides: StyleOverrides = {},
): Readonly<Record<StyleName, TextStyle>> {
  return StyleSheet.create(
    withOverrides(overrides, c.fontFamily, {
      card: {
        width: '100%',
        maxWidth: 400,
        alignSelf: 'center',
        padding: 32,
        gap: 16,
        backgroundColor: c.background,
        borderColor: c.border,
        borderWidth: 1,
        borderRadius: c.radius * 2,
        shadowColor: '#000',
        shadowOpacity: 0.06,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: 4 },
        elevation: 2,
      },
      title: { fontSize: 22, fontWeight: '600', letterSpacing: -0.4, color: c.foreground },
      subtitle: { fontSize: 14, color: c.muted },
      form: { gap: 16 },
      field: { gap: 8 },
      label: { fontSize: 13, fontWeight: '500', color: c.foreground },
      inputRow: { flexDirection: 'row', alignItems: 'center' },
      input: {
        flex: 1,
        minHeight: 40,
        paddingHorizontal: 12,
        paddingVertical: 8,
        fontSize: 16,
        color: c.foreground,
        backgroundColor: c.inputBackground,
        borderColor: c.inputBorder,
        borderWidth: 1,
        borderRadius: c.radius,
        textAlign: 'auto',
      },
      invalid: { borderColor: c.danger },
      focused: { borderColor: c.ring, borderWidth: 2, paddingHorizontal: 11 },
      inputAction: {
        position: 'absolute',
        end: 4,
        minHeight: 32,
        paddingHorizontal: 8,
        justifyContent: 'center',
        borderRadius: c.radius - 2,
      },
      inputActionText: { fontSize: 13, fontWeight: '500', color: c.muted },
      pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
      code: { letterSpacing: 4, textAlign: 'center', writingDirection: 'ltr' },
      error: { fontSize: 13, color: c.danger },
      hint: { fontSize: 13, color: c.muted },
      button: {
        minHeight: 40,
        paddingHorizontal: 16,
        flexDirection: 'row',
        gap: 8,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderRadius: c.radius,
        backgroundColor: c.accent,
        borderColor: c.accent,
      },
      secondary: { backgroundColor: c.inputBackground, borderColor: c.border },
      disabled: { opacity: 0.5 },
      buttonText: { fontSize: 14, fontWeight: '500', color: c.accentForeground },
      secondaryText: { color: c.foreground },
      link: { minHeight: 40, justifyContent: 'center' },
      linkText: { fontSize: 13, fontWeight: '500', color: c.foreground },
      alert: { padding: 12, borderWidth: 1, borderRadius: c.radius, fontSize: 14 },
      alertError: { color: c.danger, borderColor: c.danger },
      alertSuccess: { color: c.success, borderColor: c.success },
      row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
      check: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8 },
      box: {
        width: 20,
        height: 20,
        borderWidth: 1,
        borderColor: c.inputBorder,
        borderRadius: 4,
        alignItems: 'center',
        justifyContent: 'center',
      },
      boxOn: { backgroundColor: c.accent, borderColor: c.accent },
      meter: { height: 4, borderRadius: 2, backgroundColor: c.border, overflow: 'hidden' },
      meterFill: { height: '100%', backgroundColor: c.foreground },
      avatar: {
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: c.border,
      },
      avatarText: { fontSize: 12, fontWeight: '600', color: c.foreground },
      danger: { backgroundColor: c.danger, borderColor: c.danger },
      dangerText: { color: c.dangerForeground },
      list: { gap: 0 },
      item: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderColor: c.border,
      },
      itemText: { flexShrink: 1, gap: 4 },
      badge: {
        alignSelf: 'flex-start',
        paddingHorizontal: 8,
        paddingVertical: 2,
        fontSize: 12,
        color: c.foreground,
        borderWidth: 1,
        borderColor: c.border,
        borderRadius: 999,
      },
      secret: {
        padding: 12,
        fontSize: 14,
        fontFamily: 'monospace',
        color: c.foreground,
        borderWidth: 1,
        borderColor: c.border,
        borderRadius: c.radius,
        writingDirection: 'ltr',
      },
      heading: { fontSize: 16, fontWeight: '600', color: c.foreground },
      chip: {
        minHeight: 40,
        paddingHorizontal: 12,
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: c.border,
        borderRadius: c.radius,
      },
      chipOn: { backgroundColor: c.accent, borderColor: c.accent },
      chipTextOn: { color: c.accentForeground },
      page: { flex: 1, backgroundColor: c.background },
      pageContent: { flexGrow: 1, justifyContent: 'center', padding: 16, gap: 24 },
      backdrop: {
        flex: 1,
        justifyContent: 'center',
        padding: 16,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
      },
      divider: { fontSize: 13, color: c.muted, textAlign: 'center' },
    }),
  )
}

const TEXT_STYLES: readonly StyleName[] = [
  'title',
  'subtitle',
  'label',
  'input',
  'inputActionText',
  'error',
  'hint',
  'buttonText',
  'linkText',
  'alert',
  'avatarText',
  'badge',
  'heading',
  'divider',
]

/** Lays the app's own styles over the built-in ones. */
function withOverrides(
  overrides: StyleOverrides,
  fontFamily: string | undefined,
  styles: Record<StyleName, TextStyle>,
): Record<StyleName, TextStyle> {
  const out = withFont(fontFamily, styles)
  const own = Object.entries(overrides) as [StyleName, TextStyle | undefined][]
  return {
    ...out,
    ...Object.fromEntries(own.map(([name, style]) => [name, { ...out[name], ...style }])),
  }
}

/** Puts the theme's font on every style that draws text, except the monospace secret. */
function withFont(
  fontFamily: string | undefined,
  styles: Record<StyleName, TextStyle>,
): Record<StyleName, TextStyle> {
  if (!fontFamily) return styles
  const out = { ...styles }
  for (const name of TEXT_STYLES) out[name] = { ...out[name], fontFamily }
  return out
}
