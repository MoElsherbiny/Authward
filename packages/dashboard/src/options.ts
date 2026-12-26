import { AuthwardError } from '@authward/core'
import type { DashboardOptions, ResolvedDashboard } from './types'

function invalid(name: string, message: string): AuthwardError {
  return new AuthwardError('INVALID_OPTIONS', {
    message: `Invalid option dashboard.${name}: ${message}`,
  })
}

function basePath(value: string | undefined): string {
  const path = value ?? '/auth-admin'
  if (!/^\/[a-z0-9][a-z0-9/_-]*$/i.test(path) || path.endsWith('/') || path.includes('//'))
    throw invalid('basePath', 'use a path such as "/auth-admin", with no trailing "/".')
  return path
}

const LOCAL_BASE = 'https://a.invalid'

const hasControlCharacter = (value: string): boolean =>
  [...value].some((char) => (char.codePointAt(0) ?? 0) < 0x20 || char === '\u007f')

/** A same-site path such as `/` or `/sign-in`, never a full URL another site could own. */
function localPath(name: string, value: string | undefined): string {
  const path = value ?? '/'
  if (
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path.includes('\\') ||
    hasControlCharacter(path)
  )
    throw invalid(name, 'use a path on this site that starts with a single "/".')
  let parsed: URL
  try {
    parsed = new URL(path, LOCAL_BASE)
  } catch {
    throw invalid(name, 'use a path on this site that starts with a single "/".')
  }
  if (parsed.origin !== LOCAL_BASE || parsed.pathname.includes('//'))
    throw invalid(name, 'use a path on this site that starts with a single "/".')
  return `${parsed.pathname}${parsed.search}${parsed.hash}`
}

function stepUp(value: number | false | undefined): number | false {
  const seconds = value ?? 900
  if (seconds === false) return false
  if (!(Number.isInteger(seconds) && seconds >= 60 && seconds <= 3600))
    throw invalid('stepUpWithin', 'use whole seconds from 60 to 3600, or false.')
  return seconds
}

const DEFAULT_MAX_BODY_SIZE = 1_048_576

function maxBodySize(value: number | undefined): number {
  const size = value ?? DEFAULT_MAX_BODY_SIZE
  if (!(Number.isInteger(size) && size > 0))
    throw invalid('maxBodySize', 'use a positive whole number of bytes.')
  return size
}

/**
 * Fills in defaults and checks the options when the dashboard is made.
 * @throws AuthwardError INVALID_OPTIONS naming the option
 */
export function resolveDashboard(options: DashboardOptions): ResolvedDashboard {
  return {
    basePath: basePath(options.basePath),
    title: options.title,
    stepUpWithin: stepUp(options.stepUpWithin),
    signInURL: localPath('signInURL', options.signInURL),
    afterSignOutURL: localPath('afterSignOutURL', options.afterSignOutURL),
    maxBodySize: maxBodySize(options.maxBodySize),
  }
}
