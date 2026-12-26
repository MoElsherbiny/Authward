import { postToProvider } from './http'
import { checkMessage, parseAddress, requireSecret } from './message'
import type { EmailMessage, EmailSender, HttpSenderOptions } from './types'

/** Options for {@link resendSender}. */
export interface ResendOptions extends HttpSenderOptions {
  /** The Resend API key. Keep it in an environment variable. */
  readonly apiKey: string
}

/** Sends through Resend's HTTP API. */
export function resendSender(options: ResendOptions): EmailSender {
  const apiKey = requireSecret(options.apiKey, 'resendSender: apiKey')
  return async (message: EmailMessage) => {
    const normalized = checkMessage(message)
    const body = {
      from: normalized.from,
      to: [normalized.to],
      subject: normalized.subject,
      html: normalized.html,
      text: normalized.text,
      reply_to: normalized.replyTo,
      headers: normalized.headers,
    }
    await postToProvider(
      {
        provider: 'resend',
        url: 'https://api.resend.com/emails',
        headers: { authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(body),
      },
      options,
    )
  }
}

/** Options for {@link postmarkSender}. */
export interface PostmarkOptions extends HttpSenderOptions {
  /** The Postmark server token. Keep it in an environment variable. */
  readonly serverToken: string
  /** The message stream. Default `outbound`, Postmark's transactional stream. */
  readonly messageStream?: string | undefined
}

/** Sends through Postmark's HTTP API. */
export function postmarkSender(options: PostmarkOptions): EmailSender {
  const token = requireSecret(options.serverToken, 'postmarkSender: serverToken')
  return async (message: EmailMessage) => {
    const normalized = checkMessage(message)
    const body = {
      From: normalized.from,
      To: normalized.to,
      Subject: normalized.subject,
      HtmlBody: normalized.html,
      TextBody: normalized.text,
      ReplyTo: normalized.replyTo,
      MessageStream: options.messageStream ?? 'outbound',
      Headers: Object.entries(normalized.headers ?? {}).map(([Name, Value]) => ({ Name, Value })),
    }
    await postToProvider(
      {
        provider: 'postmark',
        url: 'https://api.postmarkapp.com/email',
        headers: { accept: 'application/json', 'x-postmark-server-token': token },
        body: JSON.stringify(body),
      },
      options,
    )
  }
}

/** Options for {@link sendgridSender}. */
export interface SendgridOptions extends HttpSenderOptions {
  /** The SendGrid API key. Keep it in an environment variable. */
  readonly apiKey: string
}

/** Sends through SendGrid's v3 mail API. */
export function sendgridSender(options: SendgridOptions): EmailSender {
  const apiKey = requireSecret(options.apiKey, 'sendgridSender: apiKey')
  return async (message: EmailMessage) => {
    const normalized = checkMessage(message)
    const from = parseAddress(normalized.from, 'from')
    const replyTo =
      normalized.replyTo === undefined ? undefined : parseAddress(normalized.replyTo, 'reply-to')
    const body = {
      personalizations: [{ to: [{ email: normalized.to }] }],
      from: { email: from.email, name: from.name },
      reply_to: replyTo && { email: replyTo.email, name: replyTo.name },
      subject: normalized.subject,
      content: [
        { type: 'text/plain', value: normalized.text },
        { type: 'text/html', value: normalized.html },
      ],
      headers: normalized.headers,
    }
    await postToProvider(
      {
        provider: 'sendgrid',
        url: 'https://api.sendgrid.com/v3/mail/send',
        headers: { authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(body),
      },
      options,
    )
  }
}
