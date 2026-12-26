import { randomBytes } from '../crypto/random'
import type { UrlContext } from '../http/callback-url'
import type { EmailCallback } from '../options/email-password-types'
import { issueToken } from '../verification/tokens'

const KEEP = 20
const MAX_WAIT_MS = 10_000
/** How long recent sends took, by callback. */
const recent = new WeakMap<object, number[]>()

/** Runs a send and remembers how long it took. */
export async function timedSend(callback: object, send: () => unknown): Promise<void> {
  const started = performance.now()
  try {
    await send()
  } finally {
    const times = recent.get(callback) ?? []
    recent.set(callback, [...times, performance.now() - started].slice(-KEEP))
  }
}

/**
 * Does what sending a link to a real account does, for an address that has none: it writes and
 * removes a token, then waits as long as a recent send took. Otherwise a slow mail service
 * would show, by timing alone, which addresses have an account. With `advanced.waitUntil` sends
 * happen after the response, so there is nothing to wait for.
 */
export async function pretendToSend(
  ctx: UrlContext,
  callback: EmailCallback<never> | undefined,
): Promise<void> {
  const { context } = ctx
  const subject = `nobody-${crypto.randomUUID()}`
  await issueToken(context, 'no-account', subject, 60)
  await context.store.deleteMany('verification', [
    { field: 'identifier', value: `no-account:${subject}` },
  ])
  const times = callback ? (recent.get(callback) ?? []) : []
  const pick = times[(randomBytes(1)[0] ?? 0) % Math.max(1, times.length)]
  if (pick === undefined || context.options.advanced?.waitUntil) return
  await new Promise((resolve) => setTimeout(resolve, Math.min(pick, MAX_WAIT_MS)))
}
