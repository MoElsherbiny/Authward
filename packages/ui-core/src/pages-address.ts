/** The query string as text, `URLSearchParams`, or the object a framework gives you. */
export type AuthPageSearch =
  | string
  | URLSearchParams
  | Readonly<Record<string, string | readonly string[] | undefined>>
  | null
  | undefined

const BASE_PATH = /^\/[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{1,63}$/
/** Pages that make sense to come back to after signing in. The rest would loop. */
const DESTINATIONS = ['account', 'organization', 'accept-invitation', 'consent', 'logout', 'device']

/** Refuses a base path that isn't plain segments. */
export function checkBasePath(basePath: string): string {
  if (!BASE_PATH.test(basePath)) {
    throw new Error(`Invalid option "basePath": use a path such as "/auth", not "${basePath}".`)
  }
  return basePath
}

/** The first value of a query parameter. */
export function firstParam(search: AuthPageSearch, name: string): string | null {
  if (!search) return null
  if (typeof search === 'string' || search instanceof URLSearchParams) {
    return new URLSearchParams(search).get(name)
  }
  const value = search[name]
  if (typeof value === 'string') return value
  return value?.[0] ?? null
}

/** The value, unless it is empty or too long to be real. */
export function limited(value: string | null, max: number): string | null {
  return value && value.length <= max ? value : null
}

/** The value when it is an email address. */
export function emailParam(value: string | null): string | null {
  return value && EMAIL.test(value) ? value : null
}

/** No segments means the base path, which shows sign-in; more than one is never a page. */
export function onlySegment(parts: readonly string[]): string {
  if (parts.length === 0) return 'sign-in'
  return parts.length === 1 ? (parts[0] ?? '') : ''
}

/** The page segment of a whole address, or `''` when it is outside the base path. */
export function pathWithin(path: string | null | undefined, basePath: string): string {
  const text = path?.split(/[?#]/)[0] ?? ''
  const inside = text === basePath || text.startsWith(`${basePath}/`)
  // An absolute address outside the base path is not one of these pages.
  if (text.startsWith('/') && !inside) return ''
  const rest = inside ? text.slice(basePath.length) : text
  return onlySegment(rest.split('/').filter(Boolean))
}

/** Sending people back to a sign-in page after signing in would loop; other pages are fine. */
export function loops(next: string, basePath: string): boolean {
  if (next !== basePath && !next.startsWith(`${basePath}/`) && !next.startsWith(`${basePath}?`)) {
    return false
  }
  return !DESTINATIONS.includes(next.slice(basePath.length + 1).split(/[?#]/)[0] ?? '')
}
