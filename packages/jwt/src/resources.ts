/** The URL, or `null` when the text is not one. */
export function parseUrl(value: string): URL | null {
  try {
    return new URL(value)
  } catch {
    return null
  }
}

/**
 * Checks a list of API URLs and maps each normalised URL to the one written, so
 * `https://api.example.com` and `https://api.example.com/` are the same API.
 */
export function resourceMap(
  list: readonly string[],
  stop: (message: string) => never,
): ReadonlyMap<string, string> {
  if (list.length > 20) stop('resources may list at most 20 APIs.')
  const map = new Map<string, string>()
  for (const value of list) {
    const url = parseUrl(value)
    const local = url?.hostname === 'localhost' || url?.hostname === '127.0.0.1'
    const scheme = url?.protocol === 'https:' || (url?.protocol === 'http:' && local)
    if (!url || !scheme || url.hash || url.username || url.password || value.length > 255)
      return stop(
        `the resource "${value}" must be an https URL with no fragment or user info, up to 255 characters.`,
      )
    map.set(url.href, value)
  }
  return map
}

/** The configured API a `resource` parameter names, however its URL was written. */
export function findResource(resources: ReadonlyMap<string, string>, given: string): string | null {
  const url = parseUrl(given)
  if (!url || given.includes('#')) return null
  return resources.get(url.href) ?? null
}
