import { emailError } from '../errors'
import { postToProvider } from './http'
import { checkMessage, parseAddress, requireSecret } from './message'
import type { EmailMessage, EmailSender, HttpSenderOptions } from './types'

/** Options for {@link cloudflareEmailSender}. */
export interface CloudflareEmailOptions extends HttpSenderOptions {
  /** Your Cloudflare account id. */
  readonly accountId: string
  /** An API token allowed to send email. Keep it in a secret, never in code. */
  readonly apiToken: string
}

const ACCOUNT_ID = /^[a-f0-9]{32}$/

/** Sends through Cloudflare Email Service's REST API, from any runtime. */
export function cloudflareEmailSender(options: CloudflareEmailOptions): EmailSender {
  const token = requireSecret(options.apiToken, 'cloudflareEmailSender: apiToken')
  if (!ACCOUNT_ID.test(options.accountId)) {
    throw emailError('EMAIL_INVALID_MESSAGE', 'cloudflareEmailSender: accountId is not valid.')
  }
  const url = `https://api.cloudflare.com/client/v4/accounts/${options.accountId}/email/sending/send`
  return async (message: EmailMessage) => {
    const normalized = checkMessage(message)
    const headers: Record<string, string> = { ...normalized.headers }
    if (normalized.replyTo !== undefined) headers['Reply-To'] = normalized.replyTo
    const body = {
      from: normalized.from,
      to: normalized.to,
      subject: normalized.subject,
      html: normalized.html,
      text: normalized.text,
      headers,
    }
    const response = await postToProvider(
      {
        provider: 'cloudflare',
        url,
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
        keepBody: true,
      },
      options,
    )
    const result = (await response.json().catch(() => null)) as { success?: unknown } | null
    if (result?.success !== true) {
      throw emailError('EMAIL_SEND_FAILED', 'The email could not be sent.', {
        provider: 'cloudflare',
      })
    }
  }
}

/** The shape of a Worker's `send_email` binding that {@link cloudflareBindingSender} uses. */
export interface SendEmailBinding {
  send(message: {
    readonly from: string | { readonly email: string; readonly name: string }
    readonly to: string
    readonly subject: string
    readonly html: string
    readonly text: string
    readonly replyTo?: string | undefined
    readonly headers?: Readonly<Record<string, string>> | undefined
  }): Promise<unknown>
}

/** Sends through a Worker's `send_email` binding. No API key is needed. */
export function cloudflareBindingSender(binding: SendEmailBinding): EmailSender {
  return async (message: EmailMessage) => {
    const normalized = checkMessage(message)
    const from = parseAddress(normalized.from, 'from')
    try {
      await binding.send({
        from: from.name ? { email: from.email, name: from.name } : from.email,
        to: normalized.to,
        subject: normalized.subject,
        html: normalized.html,
        text: normalized.text,
        replyTo: normalized.replyTo,
        headers: normalized.headers,
      })
    } catch (error) {
      throw emailError('EMAIL_SEND_FAILED', 'The email could not be sent.', {
        provider: 'cloudflare-binding',
        name: error instanceof Error ? error.name : 'Error',
      })
    }
  }
}
