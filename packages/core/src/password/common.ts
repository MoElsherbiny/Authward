import { COMMON_PASSWORDS } from './common-list'

let common: ReadonlySet<string> | undefined

function commonSet(): ReadonlySet<string> {
  common ??= new Set(COMMON_PASSWORDS.flatMap((line) => line.split(' ')))
  return common
}

/** The password without digits and symbols around it, so `Sunshine2026!` reads `sunshine`. */
function core(lower: string): string {
  return lower.replace(/^[^a-z]+/, '').replace(/[^a-z]+$/, '')
}

/**
 * Whether a password is one of the 3,000 most common, ignoring case and digits or symbols
 * added at either end.
 */
export function isCommonPassword(password: string): boolean {
  const lower = password.toLowerCase()
  const set = commonSet()
  return set.has(lower) || set.has(core(lower))
}

/** Splits names and addresses into words of 4 letters or more, lowercased. */
export function contextWordsFrom(values: readonly string[]): string[] {
  return values
    .flatMap((value) => value.toLowerCase().split(/[^\p{L}\p{N}]+/u))
    .filter((word) => word.length >= 4)
}

/** Whether a password contains any of the words, such as the user's name or the app name. */
export function leansOnContext(password: string, words: readonly string[]): boolean {
  const lower = password.toLowerCase()
  return words.some((word) => lower.includes(word))
}
