import { emailError } from '../errors'
import type { HttpSenderOptions } from './types'

/** A JSON POST to an email provider. */
export interface ProviderRequest {
  readonly provider: string
  readonly url: string
  readonly headers: Readonly<Record<string, string>>
  readonly body: string
  /** Set true only when the caller reads `response.body` (e.g. `response.json()`). */
  readonly keepBody?: boolean | undefined
}

function resolveTimeout(timeout: number | undefined): number {
  if (timeout === undefined) return 10_000
  if (!Number.isInteger(timeout) || timeout < 100 || timeout > 60_000) {
    throw emailError('EMAIL_INVALID_MESSAGE', 'timeout must be from 100 to 60000 milliseconds.')
  }
  return timeout
}

/**
 * Sends the request with a timeout and no redirects. Only the provider name and the HTTP
 * status go into the error's cause: the response body is never read into errors or logs.
 */
export async function postToProvider(
  request: ProviderRequest,
  options: HttpSenderOptions,
): Promise<Response> {
  const fetcher = options.fetch ?? fetch
  const timeout = resolveTimeout(options.timeout)
  let response: Response
  try {
    response = await fetcher(request.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...request.headers },
      body: request.body,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeout),
    })
  } catch (error) {
    const kind = error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'network'
    throw emailError('EMAIL_SEND_FAILED', 'The email could not be sent.', {
      provider: request.provider,
      kind,
    })
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw emailError('EMAIL_SEND_FAILED', 'The email could not be sent.', {
      provider: request.provider,
      status: response.status,
    })
  }
  if (!request.keepBody) {
    await response.body?.cancel().catch(() => undefined)
  }
  return response
}
