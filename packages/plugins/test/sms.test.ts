import { describe, expect, it, vi } from 'vitest'
import { phoneNumber } from '../src/phone-number/plugin'
import { consoleSms, messageBirdSms, twilioSms, vonageSms } from '../src/shared/sms'
import { Browser, pluginAuth } from './fixtures/harness'

type Call = { url: string; headers: Headers; body: URLSearchParams }

function recorder(status = 200, answer = '{"messages":[{"status":"0"}]}') {
  const calls: Call[] = []
  const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(url),
      headers: new Headers(init?.headers),
      body: new URLSearchParams(String(init?.body)),
    })
    return new Response(answer, { status })
  }) as typeof fetch
  return { calls, fetcher }
}

const MESSAGE = { to: '+14155550123', body: 'Your code is 123456.' }

describe('SMS senders', () => {
  it('sends through Twilio by SMS and by WhatsApp', async () => {
    // Arrange
    const { calls, fetcher } = recorder()
    const sms = twilioSms({ accountSid: 'AC1', authToken: 't', from: '+15550001', fetch: fetcher })
    const whatsapp = twilioSms({
      accountSid: 'AC1',
      authToken: 't',
      from: '+15550001',
      channel: 'whatsapp',
      fetch: fetcher,
    })

    // Act
    await sms(MESSAGE)
    await whatsapp(MESSAGE)

    // Assert
    expect(calls[0]?.url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json')
    expect(calls[0]?.headers.get('authorization')).toBe(`Basic ${btoa('AC1:t')}`)
    expect(calls[0]?.body.get('To')).toBe(MESSAGE.to)
    expect(calls[1]?.body.get('To')).toBe(`whatsapp:${MESSAGE.to}`)
    expect(calls[1]?.body.get('From')).toBe('whatsapp:+15550001')
  })

  it('uses a Twilio Messaging Service when from starts with MG', async () => {
    // Arrange
    const { calls, fetcher } = recorder()

    // Act
    await twilioSms({ accountSid: 'AC1', authToken: 't', from: 'MG42', fetch: fetcher })(MESSAGE)

    // Assert
    expect(calls[0]?.body.get('MessagingServiceSid')).toBe('MG42')
    expect(calls[0]?.body.has('From')).toBe(false)
  })

  it('sends through Vonage and MessageBird without the plus sign', async () => {
    // Arrange
    const { calls, fetcher } = recorder()

    // Act
    await vonageSms({ apiKey: 'k', apiSecret: 's', from: 'App', fetch: fetcher })(MESSAGE)
    await messageBirdSms({ accessKey: 'a', originator: 'App', fetch: fetcher })(MESSAGE)

    // Assert
    expect(calls[0]?.body.get('to')).toBe('14155550123')
    expect(calls[0]?.body.get('text')).toBe(MESSAGE.body)
    expect(calls[1]?.headers.get('authorization')).toBe('AccessKey a')
    expect(calls[1]?.body.get('recipients')).toBe('14155550123')
  })

  it('throws when the provider refuses the message', async () => {
    // Arrange
    const { fetcher } = recorder(401)

    // Act and Assert
    await expect(
      vonageSms({ apiKey: 'k', apiSecret: 's', from: 'App', fetch: fetcher })(MESSAGE),
    ).rejects.toMatchObject({ code: 'INTERNAL_ERROR' })
  })

  it('notices a message Vonage refuses with a 200 answer, and keeps the number out', async () => {
    // Arrange
    const refusal = { status: '9', 'error-text': 'Quota exceeded for 14155550123' }
    const refused = recorder(200, JSON.stringify({ messages: [{ status: '0' }, refusal] }))
    const odd = recorder(200, 'not json')
    const via = (fetcher: typeof fetch) =>
      vonageSms({ apiKey: 'k', apiSecret: 's', from: 'App', fetch: fetcher })(MESSAGE)

    // Act
    const error = (await via(refused.fetcher).catch((e: unknown) => e)) as { cause: Error }

    // Assert
    expect(error.cause.message).toContain('status 9: Quota exceeded')
    expect(error.cause.message).not.toContain('4155550123')
    await expect(via(odd.fetcher)).rejects.toMatchObject({ code: 'INTERNAL_ERROR' })
  })

  it('logs with the console sender, but never in production', async () => {
    // Arrange
    const lines: string[] = []

    // Act
    await consoleSms((line) => void lines.push(line))(MESSAGE)
    vi.stubEnv('NODE_ENV', 'production')
    const production = consoleSms()(MESSAGE).finally(() => vi.unstubAllEnvs())

    // Assert
    expect(lines).toEqual([`SMS to ${MESSAGE.to}: ${MESSAGE.body}`])
    await expect(production).rejects.toMatchObject({ code: 'INTERNAL_ERROR' })
  })

  it('writes the default message, or the app message, for phoneNumber', async () => {
    // Arrange
    const bodies: string[] = []
    const sms = async ({ body }: { body: string }) => void bodies.push(body)
    const plain = pluginAuth([
      phoneNumber({ sms, signUpOnVerification: { getTempEmail: () => 'a@phone.test' } }),
    ]).auth
    const custom = pluginAuth([
      phoneNumber({
        sms,
        message: (code) => `Code: ${code}`,
        signUpOnVerification: { getTempEmail: () => 'a@phone.test' },
      }),
    ]).auth

    // Act
    for (const auth of [plain, custom])
      await new Browser(auth).call('/phone-number/send-otp', { body: { phoneNumber: MESSAGE.to } })

    // Assert
    expect(bodies[0]).toMatch(/^Your code is \d{6}\. It expires in 5 minutes\.$/)
    expect(bodies[1]).toMatch(/^Code: \d{6}$/)
  })
})
