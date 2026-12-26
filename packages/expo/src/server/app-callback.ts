import { checkCallbackURL, type EndpointContext } from '@authward/core'
import { expoError } from './errors'
import type { ResolvedExpo } from './settings'

// biome-ignore lint/suspicious/noControlCharactersInRegex: the point is to refuse them
const CONTROL = /[\u0000-\u001f\u007f\\]/

function customScheme(settings: ResolvedExpo, url: URL, raw: string): boolean {
  const scheme = url.protocol.slice(0, -1).toLowerCase()
  if (!settings.schemes.has(scheme)) return false
  return raw.toLowerCase().startsWith(`${scheme}:`) && url.username === '' && url.password === ''
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '[::1]'])

/** A desktop app's loopback link: http, a literal loopback address and an explicit port. */
function loopbackLink(settings: ResolvedExpo, url: URL, raw: string): boolean {
  if (!settings.loopback || url.protocol !== 'http:' || url.port === '') return false
  if (url.username !== '' || url.password !== '') return false
  const host = /^http:\/\/([^/?#]+)/i.exec(raw)?.[1]?.toLowerCase()
  return LOOPBACK_HOSTS.has(url.hostname) && host === `${url.hostname}:${url.port}`
}

function trustedHttps(ctx: EndpointContext, url: URL): boolean {
  if (url.protocol !== 'https:') return false
  try {
    return checkCallbackURL(ctx, url.toString()) !== undefined
  } catch {
    return false
  }
}

/**
 * Checks where the app wants the one-time code sent: an allowed custom scheme, an https
 * universal link on a trusted origin, or, with `loopback`, a desktop app's loopback link. Relative paths and every other scheme are refused.
 * @returns the link, normalized, without any `code`, `error` or fragment it carried
 * @throws AuthwardError EXPO_INVALID_CALLBACK
 */
export function checkAppCallback(
  ctx: EndpointContext,
  settings: ResolvedExpo,
  raw: string,
): string {
  if (CONTROL.test(raw)) throw expoError('EXPO_INVALID_CALLBACK')
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw expoError('EXPO_INVALID_CALLBACK')
  }
  if (
    !customScheme(settings, url, raw) &&
    !loopbackLink(settings, url, raw) &&
    !trustedHttps(ctx, url)
  )
    throw expoError('EXPO_INVALID_CALLBACK')
  url.hash = ''
  for (const key of ['code', 'error', 'state']) url.searchParams.delete(key)
  return url.toString()
}
