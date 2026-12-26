import { ar as arBase } from './ar'
import { arAccount } from './ar-account'
import { arFlows } from './ar-flows'
import { arOrg } from './ar-org'
import { en as enBase } from './en'
import { enAccount } from './en-account'
import { enFlows } from './en-flows'
import { enOrg } from './en-org'

type EnglishKey =
  keyof typeof enBase | keyof typeof enAccount | keyof typeof enOrg | keyof typeof enFlows

/** English wording for every flow. Every other locale fills these keys. */
const en: Readonly<Record<EnglishKey, string>> = {
  ...enBase,
  ...enAccount,
  ...enOrg,
  ...enFlows,
}
/** Arabic wording for every flow, shown right to left. Fills the same keys as {@link en}. */
const ar: Messages = { ...arBase, ...arAccount, ...arOrg, ...arFlows }

/** A key with built-in wording, such as `errors.invalidCode`. */
export type UiMessageKey = keyof typeof en

/** The plural forms `Intl.PluralRules` tells apart. A form is a key ending in `_one`, `_few`… */
export type PluralForm = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other'

/**
 * Wording for one language, keyed like `errors.invalidCode`. A key that counts something can
 * have more forms, such as `labels.days_one` beside `labels.days`.
 */
export type Messages = {
  readonly [K in UiMessageKey | `${UiMessageKey}_${PluralForm}`]?: string
}

/** A language the views can show. */
export interface UiLocale {
  readonly code: string
  readonly dir: 'ltr' | 'rtl'
  readonly messages: Messages
}

/** English and Arabic ship built in. */
export const uiLocales: readonly UiLocale[] = [
  { code: 'en', dir: 'ltr', messages: en },
  { code: 'ar', dir: 'rtl', messages: ar },
]

/** The keys a locale has no wording for, which show in English. Check it in a test. */
export function missingKeys(messages: Messages): UiMessageKey[] {
  return (Object.keys(en) as UiMessageKey[]).filter((key) => messages[key] === undefined)
}

/**
 * Adds or overrides wording on top of a built-in language (English by default). TypeScript
 * refuses keys that don't exist, and {@link missingKeys} lists the ones left out.
 */
export function defineUiLocale(input: {
  readonly code: string
  readonly dir?: 'ltr' | 'rtl' | undefined
  readonly messages: Messages
  readonly base?: string | undefined
}): UiLocale {
  const base = pickUiLocale(input.base ?? 'en')
  return {
    code: input.code,
    dir: input.dir ?? base.dir,
    messages: { ...base.messages, ...input.messages },
  }
}

/** Finds a locale by code or its base language, falling back to English. */
export function pickUiLocale(
  wanted: string | null | undefined,
  locales: readonly UiLocale[] = uiLocales,
): UiLocale {
  const code = (wanted ?? '').toLowerCase()
  const exact = locales.find((locale) => locale.code.toLowerCase() === code)
  const base = locales.find((locale) => locale.code.toLowerCase() === code.split('-')[0])
  return exact ?? base ?? (uiLocales[0] as UiLocale)
}

/** Which form a language uses for a count. Some React Native engines don't know: then none. */
function pluralForm(code: string, count: number): string | null {
  try {
    return new Intl.PluralRules(code).select(count)
  } catch {
    return null
  }
}

/**
 * Looks up a key and fills `{name}` placeholders. With `{count}`, the plural form of the
 * language is used where the locale has one. Missing keys fall back to English, then to the
 * key itself. Values are plain text: views must still render them as text, never
 * as HTML.
 */
export function translate(
  locale: UiLocale,
  key: string,
  values: Readonly<Record<string, string | number>> = {},
): string {
  const own = locale.messages as Readonly<Record<string, string | undefined>>
  const form = typeof values.count === 'number' ? pluralForm(locale.code, values.count) : null
  const english = en as Readonly<Record<string, string | undefined>>
  const template = (form ? own[`${key}_${form}`] : undefined) ?? own[key] ?? english[key] ?? key
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in values ? String(values[name]) : match,
  )
}

export { ar, en }
