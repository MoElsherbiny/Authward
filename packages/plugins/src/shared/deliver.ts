import type { AuthContext, EndpointContext } from '@authward/core'

/** How many recent sends to remember, and the longest wait to copy, in milliseconds. */
const SAMPLES = 20
const LONGEST_WAIT = 5000

const recentSends = new WeakMap<AuthContext, Map<string, number[]>>()

function samplesOf(context: AuthContext, name: string): number[] {
  const byName = recentSends.get(context) ?? new Map<string, number[]>()
  recentSends.set(context, byName)
  const samples = byName.get(name) ?? []
  byName.set(name, samples)
  return samples
}

/** Waits about as long as a real send took lately. */
async function pretendToSend(context: AuthContext, name: string): Promise<void> {
  const samples = samplesOf(context, name)
  const wait = samples[Math.floor(Math.random() * samples.length)] ?? 0
  await new Promise((resolve) => setTimeout(resolve, wait))
}

/**
 * Sends a code or link without showing whether anything was sent. An error is logged and never
 * reaches the caller. With `advanced.waitUntil` the send runs after the response. Without it
 * the response waits for the send, so a request that sends nothing waits as long as a recent
 * send took.
 * @param name names the callback in the log
 * @param send the send, or null when there is nobody to send to
 */
export async function deliverPrivately(
  ctx: Pick<EndpointContext, 'context'>,
  name: string,
  send: (() => unknown) | null,
): Promise<void> {
  const { context } = ctx
  if (context.options.advanced?.waitUntil) {
    if (send) await context.background(name, send)
    return
  }
  if (!send) return pretendToSend(context, name)
  const startedAt = performance.now()
  await context.background(name, send)
  const samples = samplesOf(context, name)
  samples.push(Math.min(performance.now() - startedAt, LONGEST_WAIT))
  if (samples.length > SAMPLES) samples.shift()
}
