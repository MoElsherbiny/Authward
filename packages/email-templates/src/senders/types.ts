/** One email, ready to send. */
export interface EmailMessage {
  /** One recipient address. */
  readonly to: string
  /** The sender, as `address` or `Name <address>`. */
  readonly from: string
  readonly subject: string
  readonly html: string
  readonly text: string
  readonly replyTo?: string | undefined
  /** Extra headers, such as `List-Unsubscribe`. Names must be plain header names. */
  readonly headers?: Readonly<Record<string, string>> | undefined
}

/** Sends one email. Throws `EMAIL_SEND_FAILED` when the provider refuses it. */
export type EmailSender = (message: EmailMessage) => Promise<void>

/** The `fetch` the HTTP senders use. Pass one in tests or to add a proxy. */
export type EmailFetch = (input: string, init: RequestInit) => Promise<Response>

/** Options every HTTP sender takes. */
export interface HttpSenderOptions {
  /** Default the global `fetch`. */
  readonly fetch?: EmailFetch | undefined
  /** Milliseconds before a request is given up. Default 10000. */
  readonly timeout?: number | undefined
}
