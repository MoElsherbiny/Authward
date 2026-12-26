import type { EmailFetch, EmailMessage } from '../src'

/** One request the fake provider received. */
export interface Received {
  readonly url: string
  readonly headers: Record<string, string>
  readonly body: unknown
}

/** A fake provider that answers with `status` and `json`, or hangs or throws. */
export function fakeFetch(
  answer: { status?: number; json?: unknown; hang?: boolean; throws?: boolean } = {},
): { fetch: EmailFetch; received: Received[] } {
  const received: Received[] = []
  const fetch: EmailFetch = (url, init) => {
    received.push({
      url,
      headers: init.headers as Record<string, string>,
      body: JSON.parse(String(init.body)),
    })
    if (answer.throws) return Promise.reject(new TypeError('network down'))
    if (answer.hang) {
      return new Promise((_, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal?.reason))
      })
    }
    const body = JSON.stringify(answer.json ?? { secret: 'leaked-body' })
    return Promise.resolve(new Response(body, { status: answer.status ?? 200 }))
  }
  return { fetch, received }
}

export const message: EmailMessage = {
  to: 'mona@example.com',
  from: 'Acme <no-reply@acme.example>',
  subject: 'Hello',
  html: '<p>Hi</p>',
  text: 'Hi',
  replyTo: 'support@acme.example',
  headers: { 'X-Entity-Ref': 'abc' },
}
