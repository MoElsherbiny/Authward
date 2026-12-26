import type { RateLimitRule } from '@authward/core'

/** One request from a Worker to the {@link AuthwardStore} Durable Object. */
export type StoreRequest =
  | { readonly op: 'get'; readonly key: string }
  | { readonly op: 'set'; readonly key: string; readonly value: string; readonly ttl?: number }
  | { readonly op: 'delete'; readonly key: string }
  | { readonly op: 'hit'; readonly key: string; readonly rule: RateLimitRule; readonly now: number }
  | { readonly op: 'increment'; readonly key: string; readonly ttl: number }

/** The longest key the store takes, in characters. Durable Object keys stop at 2 KiB. */
export const MAX_KEY_LENGTH = 512

/** The largest value the store takes, in characters. */
export const MAX_VALUE_LENGTH: number = 64 * 1024

const whole = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0

function validKey(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_KEY_LENGTH
}

function validRule(value: unknown): value is RateLimitRule {
  const rule = value as Partial<RateLimitRule> | null
  return typeof rule === 'object' && rule !== null && whole(rule.window) && whole(rule.max)
}

function validTtl(value: unknown): boolean {
  return value === undefined || (typeof value === 'number' && value > 0)
}

function parseSet(key: string, input: Record<string, unknown>): StoreRequest | null {
  const { value, ttl } = input
  if (typeof value !== 'string' || value.length > MAX_VALUE_LENGTH || !validTtl(ttl)) return null
  return { op: 'set', key, value, ...(typeof ttl === 'number' ? { ttl } : {}) }
}

/** Checks a request body, so a bad call is refused instead of written. */
export function parseStoreRequest(body: unknown): StoreRequest | null {
  if (typeof body !== 'object' || body === null) return null
  const input = body as Record<string, unknown>
  if (!validKey(input.key)) return null
  const key = input.key
  if (input.op === 'get' || input.op === 'delete') return { op: input.op, key }
  if (input.op === 'set') return parseSet(key, input)
  if (input.op === 'increment' && typeof input.ttl === 'number' && input.ttl > 0)
    return { op: 'increment', key, ttl: input.ttl }
  if (input.op === 'hit' && validRule(input.rule) && typeof input.now === 'number')
    return { op: 'hit', key, rule: input.rule, now: input.now }
  return null
}
