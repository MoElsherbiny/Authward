import { emailError } from '../errors'
import { parseAddress } from './message'
import type { EmailMessage, EmailSender } from './types'

/** Options for {@link limitPerRecipient}. */
export interface RecipientLimitOptions {
  /** Emails one address may get in the window. Default 5. */
  readonly max?: number | undefined
  /** The window, in seconds. Default 3600. */
  readonly window?: number | undefined
  /** Called when an email is dropped, for your logs. Gets no address, only the count. */
  readonly onLimited?: ((dropped: number) => void) | undefined
  /** The clock, in milliseconds. Default `Date.now`. */
  readonly now?: (() => number) | undefined
}

const MAX_TRACKED = 10_000

function whole(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
  label: string,
) {
  if (value === undefined) return fallback
  if (!Number.isInteger(value) || value < min || value > max) {
    throw emailError(
      'EMAIL_INVALID_MESSAGE',
      `limitPerRecipient: ${label} must be from ${min} to ${max}.`,
    )
  }
  return value
}

function pruneExpired(sent: Map<string, number[]>, at: number, windowMs: number): void {
  for (const [entryKey, times] of sent) {
    const active = times.filter((time) => at - time < windowMs)
    if (active.length === 0) sent.delete(entryKey)
    else if (active.length !== times.length) sent.set(entryKey, active)
  }
}

/**
 * Caps how many emails one address gets in a window, so a sign-in form can't be used to
 * flood someone's inbox. Over the cap the email is dropped quietly, not refused: refusing
 * would tell an attacker which addresses have accounts. Counts live in memory, per process;
 * pair it with the rate limits on the endpoints themselves.
 */
export function limitPerRecipient(
  sender: EmailSender,
  options: RecipientLimitOptions = {},
): EmailSender {
  const max = whole(options.max, 5, 1, 1000, 'max')
  const windowMs = whole(options.window, 3600, 1, 86_400, 'window') * 1000
  const now = options.now ?? Date.now
  const sent = new Map<string, number[]>()
  let dropped = 0
  return async (message: EmailMessage) => {
    const parsed = parseAddress(message.to, 'to')
    const at = now()
    const key = parsed.email.toLowerCase()
    const recent = (sent.get(key) ?? []).filter((time) => at - time < windowMs)
    if (recent.length >= max) {
      sent.delete(key)
      sent.set(key, recent)
      dropped += 1
      options.onLimited?.(dropped)
      return
    }
    if (!sent.has(key) && sent.size >= MAX_TRACKED) {
      pruneExpired(sent, at, windowMs)
      if (sent.size >= MAX_TRACKED) {
        const oldest = sent.keys().next().value
        if (oldest !== undefined) sent.delete(oldest)
      }
    }
    recent.push(at)
    sent.delete(key)
    sent.set(key, recent)
    await sender({ ...message, to: parsed.email })
  }
}
