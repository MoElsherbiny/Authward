import { AuthwardError } from '../domain/errors'
import { readTextLimited } from './read-limited'

/**
 * Turns repeated keys into arrays and single keys into strings. The result has no
 * prototype, so a key such as `__proto__` cannot change how objects behave.
 */
export function searchParamsToObject(params: URLSearchParams): Record<string, string | string[]> {
  const result: Record<string, string | string[]> = Object.create(null)
  for (const key of new Set(params.keys())) {
    const values = params.getAll(key)
    result[key] = values.length === 1 ? (values[0] ?? '') : values
  }
  return result
}

/**
 * Reads a request body as JSON or a URL-encoded form, within a size limit.
 * An empty body gives `undefined`.
 * @throws AuthwardError PAYLOAD_TOO_LARGE, BAD_REQUEST for broken JSON, UNSUPPORTED_MEDIA_TYPE
 */
export async function parseBody(request: Request, limit: number): Promise<unknown> {
  const text = await readTextLimited(request, limit)
  if (text === null) throw new AuthwardError('PAYLOAD_TOO_LARGE')
  if (text.trim() === '') return undefined
  const type = (request.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
  if (type === 'application/json' || type.endsWith('+json')) {
    try {
      return JSON.parse(text) as unknown
    } catch {
      throw new AuthwardError('BAD_REQUEST', { message: 'The request body is not valid JSON.' })
    }
  }
  if (type === 'application/x-www-form-urlencoded')
    return searchParamsToObject(new URLSearchParams(text))
  throw new AuthwardError('UNSUPPORTED_MEDIA_TYPE', {
    message: 'Send the body as application/json or application/x-www-form-urlencoded.',
  })
}
