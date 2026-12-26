/** One message your app would have sent. */
export interface CapturedEmail {
  /** What it is for, such as `reset-password`. */
  readonly kind: string
  /** The address or phone number it would go to, when the message has one. */
  readonly to: string
  /** The link in the message, when there is one. */
  readonly url: string | undefined
  /** The one-time token or code in the message, when there is one. */
  readonly code: string | undefined
  /** Everything Authward gave to the callback. */
  readonly data: Readonly<Record<string, unknown>>
}

/** Collects messages instead of sending them. */
export interface Inbox {
  /**
   * Makes a callback for any Authward option that sends a message, in core or in a plugin.
   * @example
   * emailOtp({ sendVerificationOTP: inbox.capture('email-otp') })
   */
  capture(kind: string): (data: object) => Promise<void>
  /** Every message, oldest first. Give an address to see only its messages. */
  all(to?: string): readonly CapturedEmail[]
  /**
   * The newest message of a kind, for one address if given.
   * @throws TypeError when there is none, with the messages that are there
   */
  last(kind: string, to?: string): CapturedEmail
  /** Forgets every message, for example between tests. */
  clear(): void
}

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

function describeMessage(kind: string, data: Readonly<Record<string, unknown>>): CapturedEmail {
  const user = data.user as { email?: unknown } | undefined
  return {
    kind,
    to: text(data.email) ?? text(data.to) ?? text(data.phoneNumber) ?? text(user?.email) ?? '',
    url: text(data.url),
    code: text(data.otp) ?? text(data.code) ?? text(data.token),
    data,
  }
}

/** Creates an empty inbox. */
export function createInbox(): Inbox {
  let messages: CapturedEmail[] = []
  const all = (to?: string) =>
    to === undefined ? [...messages] : messages.filter((message) => message.to === to)
  return {
    capture: (kind) => async (data) => {
      messages.push(describeMessage(kind, { ...data }))
    },
    all,
    last(kind, to) {
      const found = all(to).findLast((message) => message.kind === kind)
      if (found) return found
      const there = messages.map((message) => `${message.kind} to ${message.to}`).join(', ')
      throw new TypeError(
        `No "${kind}" message${to ? ` to ${to}` : ''}. The inbox has: ${there || 'nothing'}.`,
      )
    },
    clear() {
      messages = []
    },
  }
}
