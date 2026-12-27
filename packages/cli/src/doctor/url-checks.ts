import { type Env, error, type Finding, info, ok, type RawOptions, warn } from './types'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

function isLocal(url: URL): boolean {
  return LOCAL_HOSTS.has(url.hostname) || url.hostname.endsWith('.localhost')
}

function parse(value: string): URL | undefined {
  try {
    return new URL(value)
  } catch {
    return undefined
  }
}

function baseUrlCheck(value: string | undefined): Finding {
  if (value === undefined)
    return warn(
      'No baseURL. Set it, or AUTH_URL, in production so emailed links always point at your site.',
    )
  const url = parse(value)
  if (!url) return error('baseURL is not a valid URL.')
  if (url.username || url.password) return error('Remove credentials from baseURL.')
  if (url.protocol === 'http:' && !isLocal(url))
    return error(`baseURL uses http. Use https, so cookies and links can't be read on the way.`)
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return error('baseURL must use https.')
  return ok(`baseURL is ${url.origin}.`)
}

function originCheck(origin: string): Finding | undefined {
  const url = parse(origin)
  if (!url) return undefined
  if (url.username || url.password) return error('Remove credentials from trusted origins.')
  if (url.protocol === 'http:' && !isLocal(url))
    return warn(
      `The trusted origin ${url.origin} uses http. Trust only https origins in production.`,
    )
  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    return error('Trusted origins must use https.')
  return undefined
}

/** The fixed public URL: `baseURL`, its fallback, or `AUTH_URL`. A function has none to check. */
export function publicUrlOf(options: RawOptions, env: Env): string | undefined {
  const given = options.baseURL ?? env.AUTH_URL
  return typeof given === 'object' ? given.fallback : typeof given === 'string' ? given : undefined
}

/** Checks the public URL and the trusted origins. */
export function urlChecks(options: RawOptions, env: Env): Finding[] {
  const findings =
    typeof options.baseURL === 'function'
      ? [info('baseURL is worked out per request. Never build it from an unchecked Host header.')]
      : [baseUrlCheck(publicUrlOf(options, env))]
  const origins = options.trustedOrigins ?? []
  if (typeof origins === 'function')
    return [...findings, info('trustedOrigins is worked out per request, so it is not checked.')]
  for (const origin of origins) {
    const finding = originCheck(origin.replaceAll('*', 'any'))
    if (finding) findings.push(finding)
  }
  return findings
}
