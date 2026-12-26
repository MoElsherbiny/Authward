import { describe, expect, it } from 'vitest'
import {
  createEngine,
  defineUiLocale,
  email,
  en,
  errorText,
  missingKeys,
  passwordStrength,
  pickUiLocale,
  safeRedirect,
  toFlowError,
  translate,
  uiLocales,
} from '../src'

describe('safeRedirect', () => {
  it.each([
    ['/dashboard?tab=1', '/dashboard?tab=1'],
    ['//evil.com', '/'],
    ['/\\evil.com', '/'],
    ['/\t/evil.com', '/'],
    ['javascript:alert(1)', '/'],
    ['https://evil.com/x', '/'],
    ['https://user:pw@app.example.com/', '/'],
    ['https://app.example.com/x', 'https://app.example.com/x'],
    ['not a url', '/'],
    [null, '/'],
    [`/${'a'.repeat(2048)}`, '/'],
  ])('keeps %s as %s', (target, expected) => {
    // Act
    const result = safeRedirect(target, '/', ['https://app.example.com'])
    // Assert
    expect(result).toBe(expected)
  })
})

describe('validation and strength', () => {
  it.each([
    ['ada@example.com', null],
    ['ada@localhost', 'fields.invalidEmail'],
    ['', 'fields.required'],
    [`${'a'.repeat(250)}@example.com`, 'fields.invalidEmail'],
  ])('checks email %s', (value, expected) => {
    expect(email(value)).toBe(expected)
  })

  it.each([
    ['', 0],
    ['password', 0],
    ['aaaaaaaaaaaa', 0],
    ['abcabcabcabc', 0],
    ['short1', 0],
    ['lowercaseonly', 2],
    ['Mixed-Case-Passphrase-99', 4],
  ])('scores %s as %i', (value, score) => {
    expect(passwordStrength(value).score).toBe(score)
  })
})

describe('strings', () => {
  it('fills placeholders and falls back to English, then the key', () => {
    // Arrange
    const custom = defineUiLocale({ code: 'fr', messages: { 'actions.signIn': 'Se connecter' } })
    // Act
    const own = translate(custom, 'actions.signIn')
    const fallback = translate(custom, 'errors.rateLimited', { seconds: 30 })
    const unknown = translate(custom, 'nope.key')
    // Assert
    expect(own).toBe('Se connecter')
    expect(fallback).toBe('Too many requests. Wait 30 seconds and try again.')
    expect(unknown).toBe('nope.key')
  })

  it('picks Arabic for ar-EG and reads right to left', () => {
    expect(pickUiLocale('ar-EG')).toMatchObject({ code: 'ar', dir: 'rtl' })
    expect(pickUiLocale('xx').code).toBe('en')
    expect(pickUiLocale(null).code).toBe('en')
  })

  it('has every English key in Arabic', () => {
    const arabic = uiLocales[1]
    expect(missingKeys(arabic?.messages ?? {})).toEqual([])
  })
})

describe('engine', () => {
  it('maps unknown codes to the generic message and keeps retryAfter', () => {
    expect(toFlowError({ code: 'NEW', status: 500, message: 'x' })).toEqual({
      code: 'NEW',
      status: 500,
      message: 'errors.generic',
    })
    expect(toFlowError({ code: 'TOO_MANY_REQUESTS', status: 429, message: '' }, 9).retryAfter).toBe(
      9,
    )
  })

  it('notifies subscribers and stops after unsubscribe', () => {
    // Arrange
    const engine = createEngine<'a', 'one' | 'two'>('one', { a: '' })
    const seen: string[] = []
    const stop = engine.subscribe((state) => seen.push(state.values.a))
    // Act
    engine.setField('a', 'x')
    stop()
    engine.setField('a', 'y')
    engine.goTo('two', null)
    // Assert
    expect(seen).toEqual(['x'])
    expect(engine.get().step).toBe('two')
  })
})

describe('counting and waiting', () => {
  it('uses the plural form of the language where the locale has one', () => {
    // Arrange
    const arabic = pickUiLocale('ar')
    // Act
    const days = [2, 7, 30].map((count) => translate(arabic, 'labels.days', { count }))
    // Assert
    expect(days).toEqual(['يومان', '7 أيام', '30 يومًا'])
  })

  it('writes a long wait in minutes, with the real time', () => {
    // Arrange
    const t = (key: string, values?: Record<string, string | number>) =>
      translate(pickUiLocale('en'), key, values)
    const limited = { status: 429, code: 'TOO_MANY_REQUESTS', message: '' }
    // Act
    const texts = [30, 900].map((retryAfter) =>
      errorText(t, toFlowError({ ...limited, retryAfter })),
    )
    // Assert
    expect(texts).toEqual([
      'Too many requests. Wait 30 seconds and try again.',
      'Too many requests. Wait 15 minutes and try again.',
    ])
  })

  it('lists the keys a locale leaves out', () => {
    // Act
    const left = missingKeys({ 'actions.signIn': 'Se connecter' })
    // Assert
    expect(left).toHaveLength(Object.keys(en).length - 1)
  })
})
