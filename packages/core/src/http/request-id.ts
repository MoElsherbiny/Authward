import { randomString } from '../crypto/random'

const SAFE_ID = /^[A-Za-z0-9._:-]{1,128}$/

/**
 * Reads a request id set by a proxy or load balancer, or makes one. Only short ids of
 * letters, digits and `._:-` are kept, so a forged header can't inject text into logs.
 */
export function requestIdOf(headers: Headers, header: string | false): string {
  const incoming = header === false ? null : headers.get(header)
  return incoming !== null && SAFE_ID.test(incoming) ? incoming : randomString(20)
}

const ids = new WeakMap<Request, string>()

/** Remembers the id given to a request, for the events it causes. */
export function rememberRequestId(request: Request, id: string): void {
  ids.set(request, id)
}

/** The id of a request the handler is serving, or `null` for a call from the server itself. */
export const knownRequestId = (request: Request | undefined): string | null =>
  (request && ids.get(request)) ?? null
