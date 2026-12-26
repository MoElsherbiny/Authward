import { AuthwardError } from '../domain/errors'
import { readTextLimited } from '../http/read-limited'
import { ProviderFailure } from './failure'

/** How long a request to a provider may take, in milliseconds. */
const TIMEOUT_MS = 10_000

/**
 * The largest answer accepted. Some issuers are typed in by customers, and an endless answer
 * would otherwise fill the server's memory.
 */
const MAX_BYTES = 1024 * 1024

/** The fetch Authward uses to reach providers. */
export type FetchFn = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

async function readJson(response: Response, code: string): Promise<unknown> {
  try {
    const text = await readTextLimited(response, MAX_BYTES)
    if (text === null) throw new Error('The answer is larger than 1 MB.')
    return JSON.parse(text)
  } catch (cause) {
    // An error page that isn't JSON still has a status worth reporting.
    throw new AuthwardError(code, {
      cause: response.ok ? cause : ProviderFailure.from(response.status, null),
    })
  }
}

/**
 * Sends a request to a provider and reads a JSON object back.
 * @param code the error to throw when the request fails or the answer is not JSON
 * @throws AuthwardError with `code`
 */
export async function fetchJson(
  fetcher: FetchFn,
  url: string,
  init: RequestInit,
  code: string,
): Promise<Record<string, unknown>> {
  const body = await fetchJsonValue(fetcher, url, init, code)
  if (Array.isArray(body))
    throw new AuthwardError(code, { cause: new Error('Expected an object.') })
  return body as Record<string, unknown>
}

/**
 * Like {@link fetchJson}, but an array answer is allowed too, such as GitHub's email list.
 * @throws AuthwardError with `code`
 */
export async function fetchJsonValue(
  fetcher: FetchFn,
  url: string,
  init: RequestInit,
  code: string,
): Promise<Record<string, unknown> | unknown[]> {
  let response: Response
  try {
    response = await fetcher(url, {
      ...init,
      headers: { accept: 'application/json', ...(init.headers as Record<string, string>) },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: 'error',
    })
  } catch (cause) {
    throw new AuthwardError(code, { cause })
  }
  const body = await readJson(response, code)
  if (!response.ok || typeof body !== 'object' || body === null)
    throw new AuthwardError(code, { cause: ProviderFailure.from(response.status, body) })
  return body as Record<string, unknown> | unknown[]
}
