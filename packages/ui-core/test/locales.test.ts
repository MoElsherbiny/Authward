import { describe, expect, it } from 'vitest'
import { en, missingKeys, translate } from '../src'
import { de } from '../src/locales/de'
import { es } from '../src/locales/es'
import { fr } from '../src/locales/fr'
import { pt } from '../src/locales/pt'

const english: Readonly<Record<string, string>> = en
const PLURAL_SUFFIX = /_(?:zero|one|two|few|many|other)$/

/** The English key a message fills: itself, or the key its plural form belongs to. */
const englishKey = (key: string) => (key in english ? key : key.replace(PLURAL_SUFFIX, ''))

const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort()

describe.each([fr, de, es, pt])('$code wording', (locale) => {
  it('fills every English key', () => {
    // Arrange
    const { messages } = locale
    // Act
    const missing = missingKeys(messages)
    // Assert
    expect(missing).toEqual([])
  })

  it('has no unknown keys', () => {
    // Arrange
    const keys = Object.keys(locale.messages)
    // Act
    const unknown = keys.filter((key) => !(englishKey(key) in english))
    // Assert
    expect(unknown).toEqual([])
  })

  it('keeps the placeholders of the English wording', () => {
    // Arrange
    const entries = Object.entries(locale.messages)
    // Act
    const found = entries.map(([key, text]) => [key, placeholders(text)])
    // Assert
    const expected = entries.map(([key]) => [key, placeholders(english[englishKey(key)] ?? '')])
    expect(found).toEqual(expected)
  })
})

describe('plural forms', () => {
  it.each([
    { locale: fr, counts: [0, 1, 2], expected: ['0 jour', '1 jour', '2 jours'] },
    { locale: de, counts: [0, 1, 2], expected: ['0 Tage', '1 Tag', '2 Tage'] },
    { locale: es, counts: [0, 1, 2], expected: ['0 días', '1 día', '2 días'] },
    { locale: pt, counts: [1, 2, 30], expected: ['1 dia', '2 dias', '30 dias'] },
  ])('counts days in $locale.code', ({ locale, counts, expected }) => {
    // Arrange
    const key = 'labels.days'
    // Act
    const shown = counts.map((count) => translate(locale, key, { count }))
    // Assert
    expect(shown).toEqual(expected)
  })
})
