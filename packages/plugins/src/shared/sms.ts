import { AuthwardError } from '@authward/core'

/** One text message to send. `to` is in E.164 form, such as `+14155550123`. */
export interface SmsMessage {
  readonly to: string
  readonly body: string
}

/** Sends text messages. Pass one of the senders below, or your own function. */
export type SmsSender = (message: SmsMessage) => Promise<void>

type Fetch = typeof fetch

const failed = (reason: string): AuthwardError =>
  new AuthwardError('INTERNAL_ERROR', { cause: new Error(`The SMS provider ${reason}`) })

const send = async (fetcher: Fetch, url: string, init: RequestInit): Promise<Response> => {
  const response = await fetcher(url, { ...init, signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw failed(`answered ${response.status}.`)
  return response
}

/** Vonage answers 200 even for a refused message; the outcome of each part is in the body. */
async function checkVonage(response: Response): Promise<void> {
  const body = (await response.json().catch(() => null)) as {
    messages?: { status?: unknown; 'error-text'?: unknown }[]
  } | null
  const messages = Array.isArray(body?.messages) ? body.messages : []
  if (messages.length === 0) throw failed('gave an answer that could not be read.')
  const bad = messages.find((message) => String(message.status) !== '0')
  if (!bad) return
  // The text can quote the number, so long digit runs are taken out before it is logged.
  const text = String(bad['error-text'] ?? 'no reason given').replace(/\d{5,}/g, '…')
  throw failed(`refused the message with status ${String(bad.status)}: ${text}`)
}

const form = (values: Record<string, string>): URLSearchParams => new URLSearchParams(values)

/** Options for {@link twilioSms}. */
export interface TwilioOptions {
  /** Your Twilio account SID. */
  readonly accountSid: string
  /** Your Twilio auth token. Keep it in an environment variable. */
  readonly authToken: string
  /** Your Twilio number, or a Messaging Service SID starting with `MG`. */
  readonly from: string
  /** `whatsapp` sends through WhatsApp; `from` must be a WhatsApp sender. Default `sms`. */
  readonly channel?: 'sms' | 'whatsapp'
  /** The fetch to use. Default the global `fetch`. */
  readonly fetch?: Fetch
}

/** Sends codes by SMS or WhatsApp through Twilio's Messages API. */
export function twilioSms(options: TwilioOptions): SmsSender {
  const prefix = options.channel === 'whatsapp' ? 'whatsapp:' : ''
  const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(options.accountSid)}/Messages.json`
  const auth = `Basic ${btoa(`${options.accountSid}:${options.authToken}`)}`
  const sender = options.from.startsWith('MG')
    ? { MessagingServiceSid: options.from }
    : { From: `${prefix}${options.from}` }
  return async (message) => {
    await send(options.fetch ?? fetch, url, {
      method: 'POST',
      headers: { authorization: auth },
      body: form({ To: `${prefix}${message.to}`, Body: message.body, ...sender }),
    })
  }
}

/** Options for {@link vonageSms}. */
export interface VonageOptions {
  /** Your Vonage API key. */
  readonly apiKey: string
  /** Your Vonage API secret. Keep it in an environment variable. */
  readonly apiSecret: string
  /** The sender name or number. */
  readonly from: string
  /** The fetch to use. Default the global `fetch`. */
  readonly fetch?: Fetch
}

/** Sends codes by SMS through Vonage's SMS API. */
export function vonageSms(options: VonageOptions): SmsSender {
  return async (message) => {
    const response = await send(options.fetch ?? fetch, 'https://rest.nexmo.com/sms/json', {
      method: 'POST',
      body: form({
        api_key: options.apiKey,
        api_secret: options.apiSecret,
        from: options.from,
        to: message.to.slice(1),
        text: message.body,
      }),
    })
    await checkVonage(response)
  }
}

/** Options for {@link messageBirdSms}. */
export interface MessageBirdOptions {
  /** The MessageBird access key. Keep it in an environment variable. */
  readonly accessKey: string
  /** The sender name or number. */
  readonly originator: string
  /** The fetch to use. Default the global `fetch`. */
  readonly fetch?: Fetch
}

/** Sends codes by SMS through MessageBird (Bird). */
export function messageBirdSms(options: MessageBirdOptions): SmsSender {
  return async (message) => {
    await send(options.fetch ?? fetch, 'https://rest.messagebird.com/messages', {
      method: 'POST',
      headers: { authorization: `AccessKey ${options.accessKey}` },
      body: form({
        originator: options.originator,
        recipients: message.to.slice(1),
        body: message.body,
      }),
    })
  }
}

/**
 * Passes codes to a function instead of sending them, such as `consoleSms(console.log)`.
 * Without a function they go nowhere. For development only: it refuses to run when `NODE_ENV`
 * is `production`.
 */
export function consoleSms(log: (line: string) => void = () => undefined): SmsSender {
  return async (message) => {
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
      ?.env?.NODE_ENV
    if (env === 'production')
      throw new AuthwardError('INTERNAL_ERROR', {
        cause: new Error('consoleSms() is for development only.'),
      })
    log(`SMS to ${message.to}: ${message.body}`)
  }
}
