import { describe, expect, it } from 'vitest'
import { type EmailKind, renderEmail } from '../src'

const base = { appName: 'Acme' }
const kinds: readonly EmailKind[] = [
  'verifyEmail',
  'magicLink',
  'otp',
  'passwordReset',
  'invitation',
  'newDevice',
  'passwordChanged',
  'emailChangeRequested',
  'changeEmailConfirmation',
  'emailChanged',
  'accountLinked',
  'accountUnlinked',
  'deleteAccount',
  'accountDeleted',
]
const values = {
  name: 'Mona',
  url: 'https://app.example.com/verify?token=abc',
  code: '482913',
  minutes: 15,
  days: 7,
  inviterName: 'Sam',
  organizationName: 'Nile Labs',
  role: 'admin',
  device: 'Chrome on macOS',
  location: 'Cairo, Egypt',
  time: '22 Dec 2026, 11:00',
  newEmail: 'new@example.com',
  provider: 'github',
}

describe('renderEmail', () => {
  it.each(kinds.flatMap((kind) => [[kind, 'en'] as const, [kind, 'ar'] as const]))(
    'renders %s in %s with a subject, HTML and text',
    (kind, locale) => {
      // Act
      const email = renderEmail(kind, values, { ...base, locale })

      // Assert
      expect(email.locale).toBe(locale)
      expect(email.subject.length).toBeGreaterThan(5)
      expect(email.html).toContain(`lang="${locale}"`)
      expect(email.text).toContain('Acme')
      expect(email.html).not.toMatch(/\{[a-zA-Z]+\}/)
      expect(email.text).not.toMatch(/\{[a-zA-Z]+\}/)
    },
  )

  it('writes Arabic right to left and keeps codes and links left to right', () => {
    // Act
    const otp = renderEmail('otp', values, { ...base, locale: 'ar-EG' })
    const link = renderEmail('magicLink', values, { ...base, locale: 'ar' })

    // Assert
    expect(otp.html).toContain('dir="rtl"')
    expect(otp.html).toContain('text-align:right')
    expect(otp.html).toContain('<p dir="ltr"')
    expect(otp.subject).toContain('482913')
    expect(link.html).toContain('<p dir="ltr"')
  })

  it('escapes names and strips line breaks from the subject', () => {
    // Arrange
    const hostile = {
      ...values,
      inviterName: '<img src=x onerror=alert(1)>\r\nBcc: victim@example.com',
      organizationName: '"><script>alert(1)</script>',
    }

    // Act
    const email = renderEmail('invitation', hostile, base)

    // Assert
    expect(email.html).not.toContain('<script>')
    expect(email.html).not.toContain('<img src=x')
    expect(email.html).toContain('&lt;script&gt;')
    expect(email.subject).not.toMatch(/[\r\n]/)
  })

  it('removes bidirectional overrides and cuts very long names', () => {
    // Act
    const email = renderEmail(
      'verifyEmail',
      { ...values, name: `\u202Eevil${'x'.repeat(300)}` },
      base,
    )

    // Assert
    expect(email.html).not.toContain('\u202E')
    expect(email.text).toContain('…')
  })

  it.each([
    'javascript:alert(1)',
    'http://app.example.com/verify',
    'https://user:pass@app.example.com/',
    'not a url',
  ])('refuses the link %s', (url) => {
    // Act
    const act = () => renderEmail('verifyEmail', { url }, base)

    // Assert
    expect(act).toThrow(expect.objectContaining({ code: 'EMAIL_LINK_NOT_ALLOWED' }))
  })

  it('allows http only for localhost', () => {
    // Act
    const email = renderEmail('verifyEmail', { url: 'http://localhost:3000/v?t=1' }, base)

    // Assert
    expect(email.text).toContain('http://localhost:3000/v?t=1')
  })

  it('keeps links inside the trusted origins when they are set', () => {
    // Arrange
    const options = { ...base, trustedOrigins: ['https://app.example.com'] }

    // Act
    const ok = renderEmail('magicLink', { url: 'https://app.example.com/m?t=1' }, options)
    const bad = () => renderEmail('magicLink', { url: 'https://evil.example/m' }, options)

    // Assert
    expect(ok.html).toContain('https://app.example.com/m?t=1')
    expect(bad).toThrow(expect.objectContaining({ code: 'EMAIL_LINK_NOT_ALLOWED' }))
  })

  it.each([
    ['verifyEmail', {}],
    ['changeEmailConfirmation', {}],
    ['otp', { code: 'a b' }],
    ['otp', {}],
    ['magicLink', { url: 'https://a.example.com', minutes: 0 }],
    ['invitation', { url: 'https://a.example.com', days: 1.5 }],
  ] as const)('refuses %s with missing or bad values', (kind, input) => {
    // Act
    const act = () => renderEmail(kind, input, base)

    // Assert
    expect(act).toThrow(expect.objectContaining({ code: 'EMAIL_INVALID_VALUES' }))
  })

  it('shows the expiry only when minutes are given', () => {
    // Act
    const with15 = renderEmail('magicLink', { url: values.url, minutes: 15 }, base)
    const without = renderEmail('magicLink', { url: values.url }, base)

    // Assert
    expect(with15.text).toContain('15 minutes')
    expect(without.text).not.toContain('minutes')
  })

  it('uses a greeting without a name when there is none', () => {
    // Act
    const email = renderEmail('passwordChanged', {}, base)

    // Assert
    expect(email.text).toContain('Hi,')
  })

  it('applies a valid brand and refuses an unsafe one', () => {
    // Act
    const branded = renderEmail(
      'magicLink',
      { url: values.url },
      {
        ...base,
        brand: { color: '#0f62fe', logoUrl: 'https://cdn.example.com/logo.png' },
      },
    )
    const badColor = () =>
      renderEmail(
        'magicLink',
        { url: values.url },
        { ...base, brand: { color: 'red;x:expression(1)' } },
      )
    const badLogo = () =>
      renderEmail('magicLink', { url: values.url }, { ...base, brand: { logoUrl: 'javascript:1' } })

    // Assert
    expect(branded.html).toContain('background:#0f62fe')
    expect(branded.html).toContain('src="https://cdn.example.com/logo.png"')
    expect(badColor).toThrow(expect.objectContaining({ code: 'EMAIL_INVALID_VALUES' }))
    expect(badLogo).toThrow(expect.objectContaining({ code: 'EMAIL_LINK_NOT_ALLOWED' }))
  })

  it('puts the link on its own line in the text body', () => {
    // Act
    const email = renderEmail('passwordReset', values, base)

    // Assert
    expect(email.text.split('\n')).toContain(values.url)
  })
})
