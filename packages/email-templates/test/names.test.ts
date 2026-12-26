import { describe, expect, it } from 'vitest'
import { cleanName } from '../src/escape'
import { type EmailKind, renderEmail } from '../src/index'

const base = { url: 'https://app.example/x', minutes: 30, days: 2, role: 'member' }
const render = (kind: EmailKind, values: object, locale = 'en') =>
  renderEmail(kind, { ...base, ...values }, { appName: 'Acme', locale })
const LINK = /evil|claim|https?:\/\/(?!app\.example)/

describe('names people typed, in emails to someone else', () => {
  it.each([
    'You won $500, claim at evil.example/x',
    'https://evil.example',
    'www.evil.example',
    'evil。example',
    'go to http:evil',
    '10.0.0.1 claim',
  ])('greets without the name %j', (name) => {
    for (const kind of ['verifyEmail', 'passwordReset', 'changeEmailConfirmation'] as const) {
      // Act
      const { subject, html, text } = render(kind, { name })

      // Assert
      expect(text).toContain('Hi,')
      for (const part of [subject, html, text]) expect(part).not.toMatch(LINK)
    }
  })

  it('keeps an invitation readable while its names stop being links', () => {
    // Act
    const { subject, text, html } = render('invitation', {
      inviterName: 'Claim at https://evil.example/x',
      organizationName: 'Booking.com',
    })

    // Assert
    expect(subject).toBe('Claim at evil example x invited you to Booking com')
    for (const part of [text, html]) expect(part).not.toMatch(/evil\.example|Booking\.com/)
  })

  it.each([
    ['J. R. R. Tolkien', 'J. R. R. Tolkien'],
    ['J.R.R. Tolkien', 'J.R.R. Tolkien'],
    ['Dr. Ada O’Neil-Smith', 'Dr. Ada O’Neil-Smith'],
    ['منى أحمد', 'منى أحمد'],
    ['x'.repeat(50), `${'x'.repeat(39)}…`],
  ])('leaves the name %j as it is', (name, expected) => {
    // Act and assert
    expect(cleanName(name)).toBe(expected)
    expect(render('verifyEmail', { name }).text).toContain(`Hi ${expected},`)
  })
})
