import { describe, expect, it } from 'vitest'
import {
  cloudflareBindingSender,
  cloudflareEmailSender,
  nodemailerSender,
  postmarkSender,
  resendSender,
  sendgridSender,
  sesSender,
} from '../src'
import { fakeFetch, message } from './fake-fetch'

const ACCOUNT = 'a'.repeat(32)

describe('HTTP senders', () => {
  it('sends through Resend', async () => {
    // Arrange
    const { fetch, received } = fakeFetch()

    // Act
    await resendSender({ apiKey: 're_test', fetch })(message)

    // Assert
    expect(received[0]?.url).toBe('https://api.resend.com/emails')
    expect(received[0]?.headers.authorization).toBe('Bearer re_test')
    expect(received[0]?.body).toMatchObject({
      to: ['mona@example.com'],
      reply_to: 'support@acme.example',
    })
  })

  it('sends through Postmark on the transactional stream', async () => {
    // Arrange
    const { fetch, received } = fakeFetch()

    // Act
    await postmarkSender({ serverToken: 'pm', fetch })(message)

    // Assert
    expect(received[0]?.headers['x-postmark-server-token']).toBe('pm')
    expect(received[0]?.body).toMatchObject({
      To: 'mona@example.com',
      MessageStream: 'outbound',
      Headers: [{ Name: 'X-Entity-Ref', Value: 'abc' }],
    })
  })

  it('sends through SendGrid with the sender split into name and address', async () => {
    // Arrange
    const { fetch, received } = fakeFetch({ status: 202 })

    // Act
    await sendgridSender({ apiKey: 'SG.x', fetch })(message)

    // Assert
    expect(received[0]?.body).toMatchObject({
      personalizations: [{ to: [{ email: 'mona@example.com' }] }],
      from: { email: 'no-reply@acme.example', name: 'Acme' },
      reply_to: { email: 'support@acme.example' },
    })
  })

  it('sends through the Cloudflare REST API and checks success', async () => {
    // Arrange
    const ok = fakeFetch({ json: { success: true, result: {} } })
    const refused = fakeFetch({ json: { success: false } })

    // Act
    await cloudflareEmailSender({ accountId: ACCOUNT, apiToken: 't', fetch: ok.fetch })(message)
    const failed = await cloudflareEmailSender({
      accountId: ACCOUNT,
      apiToken: 't',
      fetch: refused.fetch,
    })(message).catch((error: unknown) => error)

    // Assert
    expect(ok.received[0]?.url).toBe(
      `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/email/sending/send`,
    )
    expect(ok.received[0]?.body).toMatchObject({ headers: { 'Reply-To': 'support@acme.example' } })
    expect(failed).toMatchObject({ code: 'EMAIL_SEND_FAILED' })
  })

  it('signs SES requests with Signature Version 4', async () => {
    // Arrange
    const { fetch, received } = fakeFetch()
    const send = sesSender({
      region: 'eu-central-1',
      credentials: { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret', sessionToken: 'tok' },
      now: () => new Date('2026-12-22T10:00:00Z'),
      fetch,
    })

    // Act
    await send(message)
    await send({ ...message, subject: 'Other' })

    // Assert
    const [first, second] = received
    expect(first?.url).toBe('https://email.eu-central-1.amazonaws.com/v2/email/outbound-emails')
    expect(first?.headers.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/20261222\/eu-central-1\/ses\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date;x-amz-security-token, Signature=[0-9a-f]{64}$/,
    )
    expect(first?.headers['x-amz-date']).toBe('20261222T100000Z')
    expect(first?.headers.authorization).not.toBe(second?.headers.authorization)
    expect(JSON.stringify(first)).not.toContain('secret"')
  })

  it.each([
    ['a provider error', { status: 500 }],
    ['a network error', { throws: true }],
  ])('reports %s without the response body', async (_, answer) => {
    // Arrange
    const { fetch } = fakeFetch(answer)

    // Act
    const error = await resendSender({ apiKey: 're_secret_value', fetch })(message).catch(
      (e: unknown) => e,
    )

    // Assert
    expect(error).toMatchObject({ code: 'EMAIL_SEND_FAILED', status: 502 })
    expect(JSON.stringify((error as Error).cause)).not.toContain('leaked-body')
    expect(JSON.stringify((error as Error).cause)).not.toContain('re_secret_value')
  })

  it('gives up after the timeout', async () => {
    // Arrange
    const { fetch } = fakeFetch({ hang: true })

    // Act
    const error = await resendSender({ apiKey: 'k', fetch, timeout: 100 })(message).catch(
      (e: unknown) => e,
    )

    // Assert
    expect(error).toMatchObject({ code: 'EMAIL_SEND_FAILED', cause: { kind: 'timeout' } })
  })
})

describe('message checks', () => {
  it.each([
    ['two recipients', { to: 'a@example.com, b@example.com' }],
    ['a line break in the recipient', { to: 'a@example.com\r\nBcc: b@example.com' }],
    ['a line break in the subject', { subject: 'Hi\r\nBcc: x@example.com' }],
    ['a blocked header', { headers: { Bcc: 'x@example.com' } }],
    ['a bad header name', { headers: { 'X Bad': '1' } }],
    ['a line break in a header', { headers: { 'X-Ok': 'a\nb' } }],
    ['a bad reply-to', { replyTo: 'not-an-address' }],
  ])('refuses %s', async (_, change) => {
    // Arrange
    const { fetch, received } = fakeFetch()

    // Act
    const error = await resendSender({ apiKey: 'k', fetch })({ ...message, ...change }).catch(
      (e: unknown) => e,
    )

    // Assert
    expect(error).toMatchObject({ code: 'EMAIL_INVALID_MESSAGE' })
    expect(received).toHaveLength(0)
  })

  it.each<() => unknown>([
    () => resendSender({ apiKey: '' }),
    () => postmarkSender({ serverToken: ' ' }),
    () => sendgridSender({ apiKey: undefined as never }),
    () => cloudflareEmailSender({ accountId: 'nope', apiToken: 't' }),
    () => sesSender({ region: 'mars', credentials: { accessKeyId: 'a', secretAccessKey: 'b' } }),
    () =>
      sesSender({ region: 'us-east-1', credentials: { accessKeyId: 'a', secretAccessKey: '' } }),
    () => resendSender({ apiKey: 'k', timeout: 5 })(message),
  ])('refuses missing secrets and bad options (%#)', async (make) => {
    // Act
    const error = await Promise.resolve()
      .then(make)
      .catch((e: unknown) => e)

    // Assert
    expect(error).toMatchObject({ code: 'EMAIL_INVALID_MESSAGE' })
  })
})

describe('binding and transport senders', () => {
  it('sends through a Workers binding and a Nodemailer transport', async () => {
    // Arrange
    const calls: unknown[] = []
    const binding = { send: async (mail: unknown) => void calls.push(mail) }
    const transport = { sendMail: async (mail: unknown) => void calls.push(mail) }

    // Act
    await cloudflareBindingSender(binding)(message)
    await nodemailerSender(transport)(message)

    // Assert
    expect(calls[0]).toMatchObject({ from: { email: 'no-reply@acme.example', name: 'Acme' } })
    expect(calls[1]).toMatchObject({ to: 'mona@example.com', replyTo: 'support@acme.example' })
  })

  it('wraps their failures without the original error', async () => {
    // Arrange
    const failing = async () => {
      throw new Error('SMTP 535 password=hunter2')
    }

    // Act
    const a = await cloudflareBindingSender({ send: failing })(message).catch((e: unknown) => e)
    const b = await nodemailerSender({ sendMail: failing })(message).catch((e: unknown) => e)

    // Assert
    for (const error of [a, b]) {
      expect(error).toMatchObject({ code: 'EMAIL_SEND_FAILED' })
      expect(JSON.stringify((error as Error).cause)).not.toContain('hunter2')
    }
  })
})
