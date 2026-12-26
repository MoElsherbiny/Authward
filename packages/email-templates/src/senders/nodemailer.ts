import { emailError } from '../errors'
import { checkMessage } from './message'
import type { EmailMessage, EmailSender } from './types'

/** The part of a Nodemailer transporter that {@link nodemailerSender} uses. */
export interface NodemailerTransport {
  sendMail(mail: {
    readonly from: string
    readonly to: string
    readonly subject: string
    readonly html: string
    readonly text: string
    readonly replyTo?: string | undefined
    readonly headers?: Readonly<Record<string, string>> | undefined
  }): Promise<unknown>
}

/** Sends through a Nodemailer transporter, for SMTP servers. Node.js only. */
export function nodemailerSender(transport: NodemailerTransport): EmailSender {
  return async (message: EmailMessage) => {
    const normalized = checkMessage(message)
    try {
      await transport.sendMail(normalized)
    } catch (error) {
      throw emailError('EMAIL_SEND_FAILED', 'The email could not be sent.', {
        provider: 'nodemailer',
        name: error instanceof Error ? error.name : 'Error',
      })
    }
  }
}
