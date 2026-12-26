import { describe, expect, it } from 'vitest'
import { authEmails, defineLocale, en, renderEmail } from '../src'
import { fill } from '../src/escape'

describe('template rendering security', () => {
  it('defangs links and domains in device, location, role and provider', () => {
    // Act
    const device = renderEmail(
      'newDevice',
      {
        device: 'Chrome https://evil.example/login',
        location: 'visit evil.example/claim now',
        time: '12:00',
      },
      { appName: 'Acme' },
    )
    const invite = renderEmail(
      'invitation',
      {
        url: 'https://app.example.com/inv',
        inviterName: 'Sam',
        organizationName: 'Acme',
        role: 'admin https://phish.example/x',
      },
      { appName: 'Acme' },
    )
    const linked = renderEmail(
      'accountLinked',
      { provider: 'https://evil.example/oauth' },
      { appName: 'Acme' },
    )

    // Assert
    for (const body of [device.html, device.text]) {
      expect(body).not.toContain('https://evil.example')
      expect(body).not.toContain('evil.example')
      expect(body).toContain('Chrome')
    }
    for (const body of [invite.html, invite.text]) {
      expect(body).not.toContain('https://phish.example')
      expect(body).not.toContain('phish.example')
      expect(body).toContain('admin')
    }
    for (const body of [linked.html, linked.text]) {
      expect(body).not.toContain('https://evil.example')
      expect(body).not.toContain('evil.example')
    }
  })

  it.each([
    'Arial; background: red',
    'Arial, url(https://evil.example/a.css)',
    'Arial} body { display: none',
    'Arial <script>',
    'Arial\\003b color:red',
    'Arial\ncolor:red',
    '   ',
  ])('rejects unsafe locale.fontFamily %j in defineLocale and renderEmail', (fontFamily) => {
    // Act
    const viaDefine = () => defineLocale({ code: 'fr', dir: 'ltr', fontFamily, messages: {} })
    const rawLocale = { ...en, code: 'fr', fontFamily }
    const viaRender = () =>
      renderEmail('passwordChanged', {}, { appName: 'Acme', locale: 'fr', locales: [rawLocale] })

    // Assert
    expect(viaDefine).toThrow(expect.objectContaining({ code: 'EMAIL_INVALID_LOCALE' }))
    expect(viaRender).toThrow(expect.objectContaining({ code: 'EMAIL_INVALID_LOCALE' }))
  })

  it('guards dictionary lookups against prototype properties', async () => {
    // Arrange
    const emails = authEmails({
      appName: 'Acme',
      from: 'no-reply@acme.example',
      send: async () => undefined,
    })

    // Act
    const filled = fill('Hi {toString} {constructor} {name}', { name: 'Mona' }, (v) => v)
    const protoNotice = await Promise.resolve()
      .then(() =>
        emails.sendSecurityNotice({
          user: { email: 'mona@example.com' },
          event: 'toString',
        }),
      )
      .catch((e: unknown) => e)

    // Assert
    expect(filled).toBe('Hi   Mona')
    expect(protoNotice).toMatchObject({ code: 'EMAIL_INVALID_VALUES' })
  })
})
