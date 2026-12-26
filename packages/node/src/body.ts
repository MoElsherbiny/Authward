import type { IncomingHttpHeaders } from 'node:http'
import { AuthwardError } from '@authward/core'
import { encodeForm } from './form'
import type { NodeRequest } from './request'

const DEFAULT_MAX_BODY_SIZE = 1_048_576
const FORM = 'application/x-www-form-urlencoded'

/** Validates and resolves `maxBodySize`, defaulting to 1 MiB. */
export function resolveMaxBodySize(size: number | undefined): number {
  if (size === undefined) return DEFAULT_MAX_BODY_SIZE
  if (!Number.isInteger(size) || size <= 0) {
    throw new AuthwardError('INVALID_OPTIONS', {
      message: 'Invalid option maxBodySize: use a positive whole number of bytes.',
    })
  }
  return size
}

/**
 * The body limit for an adapter: its own option, else `advanced.maxBodySize` of the auth
 * options, else 1 MiB.
 */
export function bodyLimitOf(auth: object, size?: number): number {
  const { options } = auth as { options?: { advanced?: { maxBodySize?: number } } }
  return resolveMaxBodySize(size ?? options?.advanced?.maxBodySize)
}

/** A request body and the content type that describes it. */
export interface ReadBody {
  readonly body: BodyInit | undefined
  /** Set only when the body had to be written again from a parsed value. */
  readonly contentType?: string | undefined
}

function checkDeclaredLength(headers: IncomingHttpHeaders, maxBodySize: number): void {
  const raw = headers['content-length']
  if (typeof raw !== 'string' || raw.trim() === '') return
  const declared = Number(raw)
  if (Number.isFinite(declared) && declared > maxBodySize) {
    throw new AuthwardError('PAYLOAD_TOO_LARGE')
  }
}

function checkSize(body: string | Uint8Array, maxBodySize: number): void {
  const size = typeof body === 'string' ? Buffer.byteLength(body, 'utf8') : body.byteLength
  if (size > maxBodySize) throw new AuthwardError('PAYLOAD_TOO_LARGE')
}

/**
 * Writes a value a framework already parsed back into the format it came in, so OAuth token
 * endpoints still see a form and SCIM still sees `application/scim+json`.
 */
function writeParsed(body: unknown, headers: IncomingHttpHeaders) {
  const original = headers['content-type']
  const type = original?.split(';')[0]?.trim().toLowerCase()
  if (type === FORM) return { body: encodeForm(body), contentType: FORM }
  return { body: JSON.stringify(body) ?? '', contentType: original ?? 'application/json' }
}

/**
 * Turns a body a framework already read into a Web request body: text and bytes as they are,
 * and a parsed value in its original format.
 * @throws AuthwardError PAYLOAD_TOO_LARGE when it is over the limit
 */
export function writeBody(
  body: unknown,
  headers: IncomingHttpHeaders,
  maxBodySize: number,
): ReadBody {
  if (typeof body === 'string' || body instanceof Uint8Array) {
    checkSize(body, maxBodySize)
    return { body: typeof body === 'string' ? body : Buffer.from(body) }
  }
  const written = writeParsed(body, headers)
  checkSize(written.body, maxBodySize)
  return written
}

/**
 * Express 4 and some Koa parsers set `body` to `{}` for a content type they skip, and leave the
 * real body in the stream.
 */
function wasSkipped(request: NodeRequest): boolean {
  const { body } = request
  if (typeof body !== 'object' || body === null || body instanceof Uint8Array) return false
  return request.readableDidRead === false && Object.keys(body).length === 0
}

function readEventStream(
  request: NodeRequest,
  maxBodySize: number,
): Promise<Buffer<ArrayBuffer> | undefined> {
  if (request.readableEnded) return Promise.resolve(undefined)
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = []
    let size = 0
    const cleanup = () => {
      request.off('data', onData)
      request.off('end', onEnd)
      request.off('error', onError)
      request.off('close', onClose)
    }
    const onData = (chunk: Uint8Array | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      size += buf.byteLength
      if (size > maxBodySize) {
        cleanup()
        request.pause()
        reject(new AuthwardError('PAYLOAD_TOO_LARGE'))
        return
      }
      chunks.push(buf)
    }
    const onEnd = () => {
      cleanup()
      resolve(chunks.length > 0 ? Buffer.concat(chunks, size) : undefined)
    }
    const onError = () => {
      cleanup()
      reject(new AuthwardError('BAD_REQUEST', { message: 'The request could not be read.' }))
    }
    const onClose = () => {
      cleanup()
      reject(new AuthwardError('BAD_REQUEST', { message: 'Request stream closed early.' }))
    }
    request.on('data', onData)
    request.on('end', onEnd)
    request.on('error', onError)
    request.on('close', onClose)
  })
}

async function readAsyncIterable(
  request: NodeRequest,
  maxBodySize: number,
): Promise<Buffer<ArrayBuffer> | undefined> {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of request) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Uint8Array)
    size += buf.byteLength
    if (size > maxBodySize) throw new AuthwardError('PAYLOAD_TOO_LARGE')
    chunks.push(buf)
  }
  return chunks.length > 0 ? Buffer.concat(chunks, size) : undefined
}

/** Reads the body once, whether or not a body parser ran first, within the size limit. */
export async function readBody(request: NodeRequest, maxBodySize: number): Promise<ReadBody> {
  if (request.method === 'GET' || request.method === 'HEAD') return { body: undefined }
  checkDeclaredLength(request.headers, maxBodySize)
  // Nest, Koa, and serverless hosts can keep the exact bytes or raw text next to the parsed value.
  const hasRawBody = request.rawBody instanceof Uint8Array || typeof request.rawBody === 'string'
  const parsed = hasRawBody ? request.rawBody : request.body
  if (parsed !== undefined && (hasRawBody || !wasSkipped(request)))
    return writeBody(parsed, request.headers, maxBodySize)
  const body =
    typeof request.on === 'function'
      ? await readEventStream(request, maxBodySize)
      : await readAsyncIterable(request, maxBodySize)
  return { body }
}
