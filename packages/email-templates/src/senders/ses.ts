import { emailError } from '../errors'
import { postToProvider } from './http'
import { checkMessage, requireSecret } from './message'
import { type AwsCredentials, signAwsRequest } from './sigv4'
import type { EmailMessage, EmailSender, HttpSenderOptions } from './types'

/** Options for {@link sesSender}. */
export interface SesOptions extends HttpSenderOptions {
  /** The AWS region, such as `eu-central-1`. */
  readonly region: string
  /** AWS credentials allowed to send with SES. Keep them in environment variables. */
  readonly credentials: AwsCredentials
  /** The signing clock. Default `() => new Date()`. */
  readonly now?: (() => Date) | undefined
}

const REGION = /^[a-z]{2}(-[a-z]+)+-\d$/

/** Sends through Amazon SES v2, signed with AWS Signature Version 4. No AWS SDK needed. */
export function sesSender(options: SesOptions): EmailSender {
  if (!REGION.test(options.region)) {
    throw emailError('EMAIL_INVALID_MESSAGE', 'sesSender: region is not a valid AWS region.')
  }
  const credentials: AwsCredentials = {
    accessKeyId: requireSecret(options.credentials?.accessKeyId, 'sesSender: accessKeyId'),
    secretAccessKey: requireSecret(
      options.credentials?.secretAccessKey,
      'sesSender: secretAccessKey',
    ),
    sessionToken: options.credentials?.sessionToken,
  }
  const url = new URL(`https://email.${options.region}.amazonaws.com/v2/email/outbound-emails`)
  return async (message: EmailMessage) => {
    const normalized = checkMessage(message)
    const body = JSON.stringify({
      FromEmailAddress: normalized.from,
      Destination: { ToAddresses: [normalized.to] },
      ReplyToAddresses: normalized.replyTo === undefined ? undefined : [normalized.replyTo],
      Content: {
        Simple: {
          Subject: { Data: normalized.subject, Charset: 'UTF-8' },
          Body: {
            Text: { Data: normalized.text, Charset: 'UTF-8' },
            Html: { Data: normalized.html, Charset: 'UTF-8' },
          },
          Headers: headerList(normalized.headers),
        },
      },
    })
    const headers = await signAwsRequest({
      url,
      body,
      region: options.region,
      service: 'ses',
      credentials,
      now: options.now?.() ?? new Date(),
    })
    await postToProvider({ provider: 'ses', url: url.href, headers, body }, options)
  }
}

function headerList(headers: EmailMessage['headers']) {
  const list = Object.entries(headers ?? {}).map(([Name, Value]) => ({ Name, Value }))
  return list.length === 0 ? undefined : list
}
