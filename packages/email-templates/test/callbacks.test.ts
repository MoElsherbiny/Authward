import { describe, expect, it } from 'vitest'
import { authEmails, type EmailMessage, limitPerRecipient } from '../src'

function setup(extra: Partial<Parameters<typeof authEmails>[0]> = {}) {
  const sent: EmailMessage[] = []
  const emails = authEmails({
    appName: 'Acme',
    from: 'Acme <no-reply@acme.example>',
    send: async (message) => void sent.push(message),
    now: () => new Date('2026-12-22T10:00:00Z'),
    ...extra,
  })
  return { emails, sent }
}

const user = { email: 'mona@example.com', name: 'Mona' }
const url = 'https://app.example.com/x?token=t'
const arabic = new Request('https://app.example.com', {
  headers: { 'accept-language': 'ar-EG,ar;q=0.9' },
})

describe('authEmails', () => {
  it('renders each core callback with the default expiry', async () => {
    // Arrange
    const { emails, sent } = setup()

    // Act
    await emails.sendVerificationEmail({ user, url })
    await emails.sendResetPassword({ user, url })
    await emails.sendDeleteAccountVerification({ user, url })
    await emails.sendMagicLink({ email: user.email, url })
    await emails.sendVerificationOTP({ email: user.email, otp: '123456' })

    // Assert
    expect(sent.map((m) => m.to)).toEqual(Array(5).fill('mona@example.com'))
    expect(sent[0]?.text).toContain('60 minutes')
    expect(sent[1]?.text).toContain('30 minutes')
    expect(sent[2]?.text).not.toContain('minutes')
    expect(sent[3]?.text).toContain('5 minutes')
    expect(sent[4]?.subject).toBe('123456 is your Acme code')
  })

  it('picks Arabic from Accept-Language, or a fixed or chosen locale', async () => {
    // Arrange
    const auto = setup()
    const fixed = setup({ locale: 'ar' })
    const picked = setup({ locale: ({ email }) => (email.endsWith('.eg') ? 'ar' : undefined) })

    // Act
    await auto.emails.sendMagicLink({ email: user.email, url }, arabic)
    await fixed.emails.sendMagicLink({ email: user.email, url })
    await picked.emails.sendMagicLink({ email: 'a@b.eg', url })
    await picked.emails.sendMagicLink({ email: 'a@b.com', url })

    // Assert
    expect(auto.sent[0]?.html).toContain('dir="rtl"')
    expect(fixed.sent[0]?.html).toContain('dir="rtl"')
    expect(picked.sent[0]?.html).toContain('dir="rtl"')
    expect(picked.sent[1]?.html).toContain('dir="ltr"')
  })

  it('maps security notices and refuses unknown ones', async () => {
    // Arrange
    const { emails, sent } = setup()

    // Act
    await emails.sendSecurityNotice({ user, event: 'password-reset' })
    await emails.sendSecurityNotice({ user, event: 'email-changed', newEmail: 'n@example.com' })
    await emails.sendSecurityNotice({ user, event: 'account-linked', providerId: 'github' })
    const unknown = await Promise.resolve()
      .then(() => emails.sendSecurityNotice({ user, event: 'other' }))
      .catch((e: unknown) => e)

    // Assert
    expect(sent[0]?.subject).toBe('Your Acme password was changed')
    expect(sent[1]?.text).toContain('n@example.com')
    expect(sent[2]?.text).toContain('github')
    expect(unknown).toMatchObject({ code: 'EMAIL_INVALID_VALUES' })
  })

  it('states invitation expiry in whole days', async () => {
    // Arrange
    const { emails, sent } = setup()

    // Act
    await emails.sendInvitationEmail({
      email: 'new@example.com',
      role: 'member',
      url,
      expiresAt: new Date('2026-12-28T09:00:00Z'),
      organization: { name: 'Nile Labs' },
      inviter: { name: 'Sam' },
    })

    // Assert
    expect(sent[0]?.subject).toBe('Sam invited you to Nile Labs')
    expect(sent[0]?.text).toContain('6 days')
  })

  it('sends new-device and account-deleted notices', async () => {
    // Arrange
    const { emails, sent } = setup({ replyTo: 'help@acme.example' })

    // Act
    await emails.sendNewDeviceAlert({
      user,
      device: 'Firefox on Linux',
      location: 'Giza',
      time: 'now',
    })
    await emails.sendAccountDeleted({ email: 'x@example.com', name: null })

    // Assert
    expect(sent[0]?.text).toContain('Firefox on Linux')
    expect(sent[0]?.replyTo).toBe('help@acme.example')
    expect(sent[1]?.text).toContain('Hi,')
  })

  it('sends change-email confirmation in English and Arabic with default and custom expiry', async () => {
    // Arrange
    const def = setup()
    const custom = setup({ expiresIn: { changeEmail: 15 } })

    // Act
    await def.emails.sendChangeEmailConfirmation({ user, newEmail: 'new@example.com', url })
    await custom.emails.sendChangeEmailConfirmation(
      { user, newEmail: 'new@example.com', url },
      arabic,
    )

    // Assert
    expect(def.sent[0]?.to).toBe('mona@example.com')
    expect(def.sent[0]?.text).toContain('new@example.com')
    expect(def.sent[0]?.text).toContain(url)
    expect(def.sent[0]?.text).toContain('60 minutes')
    expect(custom.sent[0]?.html).toContain('dir="rtl"')
    expect(custom.sent[0]?.text).toContain('new@example.com')
    expect(custom.sent[0]?.text).toContain('15')
  })
})

describe('limitPerRecipient', () => {
  it('drops emails over the cap quietly and counts them', async () => {
    // Arrange
    let clock = 0
    const delivered: string[] = []
    const dropped: number[] = []
    const send = limitPerRecipient(async (m) => void delivered.push(m.to), {
      max: 2,
      window: 60,
      now: () => clock,
      onLimited: (count) => dropped.push(count),
    })
    const mail = (to: string) => ({ to, from: 'a@acme.example', subject: 's', html: '', text: '' })

    // Act
    await send(mail('Mona@Example.com'))
    await send(mail('mona@example.com'))
    await send(mail('mona@example.com'))
    await send(mail('other@example.com'))
    clock = 61_000
    await send(mail('mona@example.com'))

    // Assert
    expect(delivered).toEqual([
      'Mona@Example.com',
      'mona@example.com',
      'other@example.com',
      'mona@example.com',
    ])
    expect(dropped).toEqual([1])
  })

  it('refuses bad limits', () => {
    // Act
    const act = () => limitPerRecipient(async () => undefined, { max: 0 })

    // Assert
    expect(act).toThrow(expect.objectContaining({ code: 'EMAIL_INVALID_MESSAGE' }))
  })
})
