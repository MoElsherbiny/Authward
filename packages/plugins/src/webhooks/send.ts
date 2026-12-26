import type { FetchFn } from '@authward/core'

/** How one attempt ended. `kind` is never the answer's body. */
export type SendResult =
  | { readonly ok: true; readonly status: number }
  | {
      readonly ok: false
      readonly status: number | null
      readonly kind: 'timeout' | 'network' | 'redirect' | 'status'
    }

/** What to send. */
export interface Outgoing {
  readonly url: string
  readonly body: string
  readonly headers: Record<string, string>
}

/**
 * Posts one delivery. Redirects are refused, so a public URL can't bounce the request to a
 * private one, and the answer's body is thrown away unread.
 */
export async function send(
  fetcher: FetchFn,
  outgoing: Outgoing,
  timeout: number,
): Promise<SendResult> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort()
      reject(new Error('timeout'))
    }, timeout)
  })
  try {
    const request = fetcher(outgoing.url, {
      method: 'POST',
      body: outgoing.body,
      headers: outgoing.headers,
      redirect: 'manual',
      signal: controller.signal,
    })
    // A fetch that ignores the signal still can't hold the delivery past the timeout.
    const response = await Promise.race([request, expired])
    await response.body?.cancel().catch(() => undefined)
    const status = response.status
    if (status >= 200 && status < 300) return { ok: true, status }
    const redirected = response.type === 'opaqueredirect' || (status >= 300 && status < 400)
    return { ok: false, status: status || null, kind: redirected ? 'redirect' : 'status' }
  } catch {
    return { ok: false, status: null, kind: controller.signal.aborted ? 'timeout' : 'network' }
  } finally {
    clearTimeout(timer)
  }
}
