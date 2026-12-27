const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const MAX_REDIRECTS = 10

export const urlOf = (input: RequestInfo | URL): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url

export function parseUrl(url: string): URL | null {
  try {
    return new URL(url)
  } catch {
    return null
  }
}

/** Without its trailing slashes. A loop, as `/\/+$/` takes quadratic time on long runs. */
function trimSlashes(value: string): string {
  let end = value.length
  while (value[end - 1] === '/') end--
  return value.slice(0, end)
}

export function normalizeBasePath(path: string | undefined): string {
  const trimmed = trimSlashes(path ?? '/api/auth')
  if (trimmed === '') return ''
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`
}

export function isTrustedTarget(url: string, origin: string, basePath: string): boolean {
  const parsed = parseUrl(url)
  if (parsed === null || parsed.origin !== origin) return false
  return (
    basePath === '' || parsed.pathname === basePath || parsed.pathname.startsWith(`${basePath}/`)
  )
}

function stripSensitiveHeaders(headers: Headers): Headers {
  const clean = new Headers(headers)
  clean.delete('x-authward-state')
  clean.delete('x-authward-client')
  clean.delete('authorization')
  return clean
}

function nextRedirectInit(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  status: number,
  headers: Headers,
): RequestInit {
  const baseMethod = (
    init?.method ?? (input instanceof Request ? input.method : 'GET')
  ).toUpperCase()
  const dropBody = status === 303 || ((status === 301 || status === 302) && baseMethod === 'POST')
  const nextHeaders = new Headers(headers)
  if (dropBody) {
    nextHeaders.delete('content-type')
    nextHeaders.delete('content-length')
  }
  const next: RequestInit = {
    ...(init ?? {}),
    method: dropBody ? 'GET' : baseMethod,
    headers: nextHeaders,
    credentials: 'omit',
  }
  if (dropBody) delete next.body
  return next
}

export interface FetchOutcome {
  readonly response: Response
  readonly trusted: boolean
  readonly finalPath: string
}

function outcomeOf(
  response: Response,
  currentUrl: string,
  origin: string,
  basePath: string,
): FetchOutcome {
  const trusted = !response.url || isTrustedTarget(response.url, origin, basePath)
  const finalPath =
    (response.url ? parseUrl(response.url)?.pathname : undefined) ??
    parseUrl(currentUrl)?.pathname ??
    ''
  return { response, trusted, finalPath }
}

/**
 * Sends a request with manual redirect handling so `x-authward-state`, `x-authward-client`,
 * and `authorization` are never forwarded across origins or outside `basePath`.
 */
export async function sendWithSafeRedirects(
  send: typeof fetch,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  headers: Headers,
  origin: string,
  basePath: string,
): Promise<FetchOutcome> {
  const mode = init?.redirect ?? (input instanceof Request ? input.redirect : 'follow')
  const initialUrl = urlOf(input)
  if (mode !== 'follow') {
    const response = await send(input, { ...init, headers, credentials: 'omit' })
    return outcomeOf(response, initialUrl, origin, basePath)
  }
  let currentInput: RequestInfo | URL = input
  let currentUrl = initialUrl
  let currentInit: RequestInit = { ...init, headers, credentials: 'omit', redirect: 'manual' }
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await send(currentInput, currentInit)
    const location = response.headers.get('location')
    if (!REDIRECT_STATUSES.has(response.status) || !location) {
      return outcomeOf(response, currentUrl, origin, basePath)
    }
    const nextUrl = new URL(location, currentUrl).toString()
    if (!isTrustedTarget(nextUrl, origin, basePath)) {
      const clean = stripSensitiveHeaders(new Headers(currentInit.headers))
      const crossInit = nextRedirectInit(currentInput, currentInit, response.status, clean)
      return {
        response: await send(nextUrl, { ...crossInit, redirect: 'follow' }),
        trusted: false,
        finalPath: '',
      }
    }
    if (hop === MAX_REDIRECTS) throw new TypeError('Too many redirects')
    currentInit = {
      ...nextRedirectInit(
        currentInput,
        currentInit,
        response.status,
        new Headers(currentInit.headers),
      ),
      redirect: 'manual',
    }
    currentInput = nextUrl
    currentUrl = nextUrl
  }
  throw new TypeError('Too many redirects')
}
