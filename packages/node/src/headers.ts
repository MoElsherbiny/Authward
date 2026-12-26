import type { IncomingHttpHeaders } from 'node:http'
import { TLSSocket } from 'node:tls'
import { AuthwardError } from '@authward/core'
import type { NodeRequest } from './request'

const HOST_PATTERN = /^(?:\[[0-9a-fA-F:.]+\]|[a-zA-Z0-9.-]+)(?::\d{1,5})?$/

/** Copies Node.js request headers into Web `Headers`, without HTTP/2 pseudo-headers. */
export function fromNodeHeaders(headers: IncomingHttpHeaders): Headers {
  const result = new Headers()
  for (const [key, value] of Object.entries(headers)) {
    // HTTP/2 pseudo-headers such as `:path`, which Web `Headers` refuse.
    if (key.startsWith(':')) continue
    if (Array.isArray(value)) for (const item of value) result.append(key, item)
    else if (value !== undefined) result.set(key, value)
  }
  return result
}

function forwardedProto(header: string | string[] | undefined): 'http' | 'https' | undefined {
  const raw = Array.isArray(header) ? header.at(-1) : header
  if (typeof raw !== 'string') return undefined
  const candidate = raw.split(',').at(-1)?.trim().toLowerCase()
  return candidate === 'http' || candidate === 'https' ? candidate : undefined
}

function isValidHostnamePart(rawHost: string): boolean {
  if (rawHost.startsWith('[')) return true
  const hostname = rawHost.split(':')[0] ?? ''
  return (
    hostname.length > 0 &&
    hostname
      .split('.')
      .every((label) => label.length > 0 && !label.startsWith('-') && !label.endsWith('-'))
  )
}

/** Validates a `Host` or `:authority` header against host injection and malformed origins. */
export function validateHost(
  rawHost: string | string[] | undefined,
  scheme: 'http' | 'https',
): string {
  if (rawHost === undefined) return 'localhost'
  if (
    typeof rawHost !== 'string' ||
    rawHost.length === 0 ||
    rawHost.length > 255 ||
    !HOST_PATTERN.test(rawHost) ||
    !isValidHostnamePart(rawHost)
  ) {
    throw new AuthwardError('BAD_REQUEST', { message: 'Invalid Host header.' })
  }
  let parsed: URL
  try {
    parsed = new URL(`${scheme}://${rawHost}`)
  } catch {
    throw new AuthwardError('BAD_REQUEST', { message: 'Invalid Host header.' })
  }
  if (
    parsed.username ||
    parsed.password ||
    parsed.pathname !== '/' ||
    parsed.search ||
    parsed.hash
  ) {
    throw new AuthwardError('BAD_REQUEST', { message: 'Invalid Host header.' })
  }
  return rawHost
}

/** The scheme and validated host the request came in on. */
export function originOf(request: NodeRequest, trustProxy: boolean): string {
  const proto = trustProxy ? forwardedProto(request.headers['x-forwarded-proto']) : undefined
  const scheme = proto ?? (request.socket instanceof TLSSocket ? 'https' : 'http')
  const host = validateHost(request.headers.host ?? request.headers[':authority'], scheme)
  return `${scheme}://${host}`
}
