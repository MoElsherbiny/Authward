import { describe, expect, it } from 'vitest'
import {
  cloudflareBindingSender,
  cloudflareEmailSender,
  type EmailFetch,
  type EmailMessage,
  limitPerRecipient,
  nodemailerSender,
  postmarkSender,
  resendSender,
  sendgridSender,
  sesSender,
} from '../src'
import { fakeFetch, message } from './fake-fetch'

const ACCOUNT = 'a'.repeat(32)
const SES_CREDS = { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret' }

describe('message validation and normalization', () => {
  it.each([
    ['leading CR in to', { to: '\rmona@example.com' }],
    ['trailing LF in to', { to: 'mona@example.com\n' }],
    ['NUL byte in to', { to: 'mona\x00@example.com' }],
    ['tab in to', { to: 'mona@example.com\t' }],
    ['display name on to', { to: 'Mona <mona@example.com>' }],
    ['angle brackets on to', { to: '<mona@example.com>' }],
    ['leading LF in from', { from: '\nAcme <no-reply@acme.example>' }],
    ['trailing CR in replyTo', { replyTo: 'support@acme.example\r' }],
    ['comma in from display name', { from: 'Acme, Evil <no-reply@acme.example>' }],
    ['semicolon in from display name', { from: 'Acme; Evil <no-reply@acme.example>' }],
    ['colon in from display name', { from: 'Acme: Evil <no-reply@acme.example>' }],
    ['backslash in from display name', { from: 'Acme\\Evil <no-reply@acme.example>' }],
    ['parens in from display name', { from: 'Acme (Evil) <no-reply@acme.example>' }],
    ['at-sign in from display name', { from: 'boss@evil.example <no-reply@acme.example>' }],
    ['comma in replyTo display name', { replyTo: 'Support, Inc <support@acme.example>' }],
    ['NUL in subject', { subject: 'Hello\x00world' }],
    ['DEL in header value', { headers: { 'X-Ok': 'val\x7fue' } }],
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

  it('transmits normalized addresses across every sender', async () => {
    // Arrange
    const padded: EmailMessage = {
      ...message,
      to: '  mona@example.com  ',
      from: '  Acme   <no-reply@acme.example>  ',
      replyTo: '  Support   <support@acme.example>  ',
    }
    const resend = fakeFetch()
    const postmark = fakeFetch()
    const sendgrid = fakeFetch({ status: 202 })
    const ses = fakeFetch()
    const cfRest = fakeFetch({ json: { success: true } })
    const nodemailerCalls: unknown[] = []
    const bindingCalls: unknown[] = []

    // Act
    await resendSender({ apiKey: 'k', fetch: resend.fetch })(padded)
    await postmarkSender({ serverToken: 'k', fetch: postmark.fetch })(padded)
    await sendgridSender({ apiKey: 'k', fetch: sendgrid.fetch })(padded)
    await sesSender({
      region: 'eu-central-1',
      credentials: SES_CREDS,
      now: () => new Date('2026-12-22T10:00:00Z'),
      fetch: ses.fetch,
    })(padded)
    await cloudflareEmailSender({ accountId: ACCOUNT, apiToken: 't', fetch: cfRest.fetch })(padded)
    await nodemailerSender({ sendMail: async (m) => void nodemailerCalls.push(m) })(padded)
    await cloudflareBindingSender({ send: async (m) => void bindingCalls.push(m) })(padded)

    // Assert
    expect(resend.received[0]?.body).toMatchObject({
      to: ['mona@example.com'],
      from: 'Acme <no-reply@acme.example>',
      reply_to: 'Support <support@acme.example>',
    })
    expect(postmark.received[0]?.body).toMatchObject({
      To: 'mona@example.com',
      From: 'Acme <no-reply@acme.example>',
      ReplyTo: 'Support <support@acme.example>',
    })
    expect(sendgrid.received[0]?.body).toMatchObject({
      personalizations: [{ to: [{ email: 'mona@example.com' }] }],
      from: { email: 'no-reply@acme.example', name: 'Acme' },
      reply_to: { email: 'support@acme.example', name: 'Support' },
    })
    expect(ses.received[0]?.body).toMatchObject({
      FromEmailAddress: 'Acme <no-reply@acme.example>',
      Destination: { ToAddresses: ['mona@example.com'] },
      ReplyToAddresses: ['Support <support@acme.example>'],
    })
    expect(cfRest.received[0]?.body).toMatchObject({
      to: 'mona@example.com',
      from: 'Acme <no-reply@acme.example>',
      headers: { 'Reply-To': 'Support <support@acme.example>' },
    })
    expect(nodemailerCalls[0]).toMatchObject({
      to: 'mona@example.com',
      from: 'Acme <no-reply@acme.example>',
      replyTo: 'Support <support@acme.example>',
    })
    expect(bindingCalls[0]).toMatchObject({
      to: 'mona@example.com',
      from: { email: 'no-reply@acme.example', name: 'Acme' },
      replyTo: 'Support <support@acme.example>',
    })
  })
})

describe('HTTP 200 OK response body draining', () => {
  function trackingFetch(json: unknown = { ok: true }) {
    let cancelled = 0
    const fetch: EmailFetch = async () => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(JSON.stringify(json)))
          controller.close()
        },
        cancel() {
          cancelled += 1
        },
      })
      return new Response(body, { status: 200 })
    }
    return { fetch, cancelled: () => cancelled }
  }

  it('cancels 200 OK response bodies in resend, postmark, sendgrid and ses', async () => {
    // Arrange
    const r = trackingFetch()
    const p = trackingFetch()
    const s = trackingFetch()
    const a = trackingFetch()

    // Act
    await resendSender({ apiKey: 'k', fetch: r.fetch })(message)
    await postmarkSender({ serverToken: 'k', fetch: p.fetch })(message)
    await sendgridSender({ apiKey: 'k', fetch: s.fetch })(message)
    await sesSender({ region: 'eu-central-1', credentials: SES_CREDS, fetch: a.fetch })(message)

    // Assert
    expect([r.cancelled(), p.cancelled(), s.cancelled(), a.cancelled()]).toEqual([1, 1, 1, 1])
  })
})

describe('limitPerRecipient hardening', () => {
  const mail = (to: string): EmailMessage => ({
    to,
    from: 'a@acme.example',
    subject: 's',
    html: '',
    text: '',
  })

  it('rejects invalid or display-named recipients before consuming quota', async () => {
    // Arrange
    const delivered: string[] = []
    const send = limitPerRecipient(async (m) => void delivered.push(m.to), { max: 1, window: 60 })

    // Act
    const displayErr = await send(mail('Mona <mona@example.com>')).catch((e: unknown) => e)
    const multiErr = await send(mail('mona@example.com, evil@example.com')).catch((e: unknown) => e)
    const crlfErr = await send(mail('mona@example.com\r\n')).catch((e: unknown) => e)
    await send(mail('  Mona@Example.com  '))
    await send(mail('mona@example.com'))

    // Assert
    for (const err of [displayErr, multiErr, crlfErr]) {
      expect(err).toMatchObject({ code: 'EMAIL_INVALID_MESSAGE' })
    }
    expect(delivered).toEqual(['Mona@Example.com'])
  })

  it('prunes expired entries before evicting active recipients at capacity', async () => {
    // Arrange
    let clock = 0
    const delivered: string[] = []
    const send = limitPerRecipient(async (m) => void delivered.push(m.to), {
      max: 1,
      window: 60,
      now: () => clock,
    })

    for (let i = 0; i < 9_999; i++) await send(mail(`u${i}@example.com`))
    clock = 30_000
    await send(mail('victim@example.com'))
    clock = 65_000
    await send(mail('fresh@example.com'))
    const before = delivered.length
    await send(mail('victim@example.com'))

    // Assert
    expect(delivered.length).toBe(before)
  })
})
