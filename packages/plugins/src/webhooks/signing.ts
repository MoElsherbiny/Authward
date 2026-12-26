import { randomBytes, timingSafeEqual } from '@authward/core'

const PREFIX = 'whsec_'
const encoder = new TextEncoder()

function toBase64(bytes: Uint8Array): string {
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text)
}

function fromBase64(text: string): Uint8Array | null {
  try {
    return Uint8Array.from(atob(text), (char) => char.charCodeAt(0))
  } catch {
    return null
  }
}

/** A new endpoint secret: `whsec_` and 32 random bytes in base64, as Standard Webhooks uses. */
export function newWebhookSecret(): string {
  return `${PREFIX}${toBase64(randomBytes(32))}`
}

async function hmac(secret: string, content: string): Promise<string | null> {
  const raw = fromBase64(secret.startsWith(PREFIX) ? secret.slice(PREFIX.length) : secret)
  if (!raw || raw.length < 16) return null
  const key = await crypto.subtle.importKey(
    'raw',
    raw as Uint8Array<ArrayBuffer>,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(content))
  return toBase64(new Uint8Array(mac))
}

/**
 * Signs a body the Standard Webhooks way: HMAC-SHA-256 of `id.timestamp.body`, returned as
 * `v1,<base64>`. Give several secrets while one rotates, and every signature is sent.
 */
export async function signWebhook(input: {
  secrets: readonly string[]
  id: string
  timestamp: number
  body: string
}): Promise<string> {
  const content = `${input.id}.${input.timestamp}.${input.body}`
  const signatures = await Promise.all(input.secrets.map((secret) => hmac(secret, content)))
  return signatures
    .filter((value): value is string => value !== null)
    .map((value) => `v1,${value}`)
    .join(' ')
}

/** The headers and body your endpoint received. */
export interface WebhookRequest {
  readonly headers: Headers
  readonly body: string
}

/**
 * Checks a webhook your endpoint received: the signature must match the secret and the
 * timestamp must be within `tolerance` seconds (default 300), so an old request can't be
 * replayed. Compare `webhook-id` with ones you have seen to drop repeats.
 * @example
 * if (!(await verifyWebhook(secret, { headers: request.headers, body }))) return new Response(null, { status: 401 })
 */
export async function verifyWebhook(
  secret: string,
  request: WebhookRequest,
  { tolerance = 300, now = Date.now() }: { tolerance?: number; now?: number } = {},
): Promise<boolean> {
  const id = request.headers.get('webhook-id')
  const timestamp = Number(request.headers.get('webhook-timestamp'))
  const sent = request.headers.get('webhook-signature') ?? ''
  if (!id || !Number.isInteger(timestamp)) return false
  if (Math.abs(now / 1000 - timestamp) > tolerance) return false
  const expected = await hmac(secret, `${id}.${timestamp}.${request.body}`)
  if (expected === null) return false
  return sent
    .split(' ')
    .some(
      (part) =>
        part.startsWith('v1,') &&
        timingSafeEqual(encoder.encode(part.slice(3)), encoder.encode(expected)),
    )
}
