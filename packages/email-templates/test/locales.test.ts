import { describe, expect, it } from 'vitest'
import {
  ar,
  builtInLocales,
  defineLocale,
  en,
  localeFromRequest,
  renderEmail,
  resolveLocale,
} from '../src'

describe('locales', () => {
  it('ships the same emails in English and Arabic', () => {
    // Assert
    expect(Object.keys(ar.messages.emails).sort()).toEqual(Object.keys(en.messages.emails).sort())
    expect(builtInLocales.map((locale) => locale.code)).toEqual(['en', 'ar'])
  })

  it('adds a language one email at a time, falling back to English', () => {
    // Arrange
    const fr = defineLocale({
      code: 'fr',
      dir: 'ltr',
      messages: {
        common: { greeting: 'Bonjour {name},' },
        emails: {
          otp: { ...en.messages.emails.otp, subject: '{code} est votre code {appName}' },
        },
      },
    })

    // Act
    const otp = renderEmail(
      'otp',
      { name: 'Léa', code: '123456' },
      { appName: 'Acme', locale: 'fr', locales: [fr] },
    )
    const reset = renderEmail(
      'passwordChanged',
      {},
      { appName: 'Acme', locale: 'fr', locales: [fr] },
    )

    // Assert
    expect(otp.subject).toBe('123456 est votre code Acme')
    expect(otp.text).toContain('Bonjour Léa,')
    expect(reset.subject).toBe('Your Acme password was changed')
  })

  it.each([[{ code: 'Not A Code', dir: 'ltr' }], [{ code: 'fr', dir: 'up' }]] as const)(
    'refuses a malformed locale %j',
    (input) => {
      // Act
      const act = () => defineLocale({ ...input, messages: {} } as never)

      // Assert
      expect(act).toThrow(expect.objectContaining({ code: 'EMAIL_INVALID_LOCALE' }))
    },
  )

  it('resolves exact codes, base languages and falls back to English', () => {
    // Assert
    expect(resolveLocale(builtInLocales, 'AR').code).toBe('ar')
    expect(resolveLocale(builtInLocales, 'ar-SA').code).toBe('ar')
    expect(resolveLocale(builtInLocales, 'de').code).toBe('en')
    expect(resolveLocale(builtInLocales, undefined).code).toBe('en')
  })

  it('reads Accept-Language by quality', () => {
    // Arrange
    const request = (value: string) =>
      new Request('https://a.example.com', { headers: { 'accept-language': value } })

    // Assert
    expect(localeFromRequest(request('de;q=1, ar-EG;q=0.8, en;q=0.5'), ['en', 'ar'])).toBe('ar')
    expect(localeFromRequest(request('en-GB, ar;q=0.9'), ['en', 'ar'])).toBe('en')
    expect(localeFromRequest(request('de, fr;q=0'), ['en', 'ar'])).toBeUndefined()
    expect(localeFromRequest(request('ar;q=abc'), ['en', 'ar'])).toBeUndefined()
    expect(localeFromRequest(undefined, ['en'])).toBeUndefined()
  })
})
