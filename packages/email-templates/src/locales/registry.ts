import { emailError } from '../errors'
import { ar } from './ar'
import { en } from './en'
import type { EmailKind, EmailWording, LocaleDefinition, LocaleMessages } from './types'

/** The languages that ship with the package. */
export const builtInLocales: readonly LocaleDefinition[] = [en, ar]

const CODE = /^[a-z]{2,3}(-[a-zA-Z0-9]{2,8})*$/
const FONT_FAMILY = /^[a-zA-Z0-9, '"-]{1,200}$/

/** Rejects CSS-injection characters in a locale font stack. */
export function checkFontFamily(fontFamily: string | undefined): string | undefined {
  if (fontFamily === undefined) return undefined
  if (fontFamily.trim() === '' || !FONT_FAMILY.test(fontFamily)) {
    throw emailError('EMAIL_INVALID_LOCALE', 'A locale fontFamily contains unsafe characters.')
  }
  return fontFamily
}

/** A new language. Missing emails fall back to `base`, which defaults to English. */
export interface LocaleInput {
  readonly code: string
  readonly dir: 'ltr' | 'rtl'
  readonly messages: {
    readonly common?: Partial<LocaleMessages['common']> | undefined
    readonly emails?: { readonly [K in EmailKind]?: EmailWording } | undefined
  }
  readonly fontFamily?: string | undefined
  readonly base?: LocaleDefinition | undefined
}

/**
 * Adds a language. Only the strings you pass change; every other string comes from `base`,
 * so a new language can be added one email at a time.
 */
export function defineLocale(input: LocaleInput): LocaleDefinition {
  if (!CODE.test(input.code)) {
    throw emailError('EMAIL_INVALID_LOCALE', `"${input.code}" is not a valid language code.`)
  }
  if (input.dir !== 'ltr' && input.dir !== 'rtl') {
    throw emailError('EMAIL_INVALID_LOCALE', 'A locale direction must be "ltr" or "rtl".')
  }
  const fontFamily = checkFontFamily(input.fontFamily)
  const base = input.base ?? en
  return {
    code: input.code,
    dir: input.dir,
    fontFamily: fontFamily ?? checkFontFamily(base.fontFamily),
    messages: {
      common: { ...base.messages.common, ...input.messages.common },
      emails: { ...base.messages.emails, ...input.messages.emails },
    },
  }
}

/** Picks the locale for `wanted`: an exact match, then the base language, then English. */
export function resolveLocale(
  locales: readonly LocaleDefinition[],
  wanted: string | undefined,
): LocaleDefinition {
  const fallback = locales.find((locale) => locale.code === 'en') ?? locales[0] ?? en
  if (!wanted) return fallback
  const lower = wanted.toLowerCase()
  const exact = locales.find((locale) => locale.code.toLowerCase() === lower)
  if (exact) return exact
  const language = lower.split('-')[0]
  return locales.find((locale) => locale.code.toLowerCase() === language) ?? fallback
}

/**
 * Reads the `Accept-Language` header and returns the best code among `codes`, by quality.
 * Returns undefined when nothing matches.
 */
export function localeFromRequest(
  request: Request | undefined,
  codes: readonly string[],
): string | undefined {
  const header = request?.headers.get('accept-language')
  if (!header) return undefined
  const ranked = header
    .slice(0, 500)
    .split(',')
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().split(';')
      const q = params.find((p) => p.trim().startsWith('q='))
      const quality = q ? Number(q.trim().slice(2)) : 1
      return { tag: tag.toLowerCase(), quality: Number.isFinite(quality) ? quality : 0, index }
    })
    .filter((entry) => entry.tag !== '' && entry.quality > 0)
    .sort((a, b) => b.quality - a.quality || a.index - b.index)
  const lower = codes.map((code) => code.toLowerCase())
  for (const { tag } of ranked) {
    const exact = lower.indexOf(tag)
    if (exact >= 0) return codes[exact]
    const base = lower.indexOf(tag.split('-')[0] ?? '')
    if (base >= 0) return codes[base]
  }
  return undefined
}
