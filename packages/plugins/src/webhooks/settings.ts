import { AuthwardError, type FetchFn } from '@authward/core'
import type { ResolveHost } from '../shared/public-address'
import { isPublicHttpsUrl } from '../shared/public-url'
import type { WebhooksOptions } from './types'

const HOST = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
const DEFAULT_SCHEDULE = [30, 120, 600, 3600, 21_600, 86_400]
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?(\/|$)/

/** The checked options. */
export interface ResolvedWebhooks {
  readonly maximumEndpoints: number
  readonly retrySchedule: readonly number[]
  readonly timeout: number
  readonly allowedHosts: readonly string[] | null
  readonly allowLocalhost: boolean
  readonly includeClientInfo: boolean
  /** `null` never turns an endpoint off. */
  readonly disableAfter: number | null
  readonly fetch: FetchFn | null
  /** `undefined` means the default lookup, over the auth's `fetch`. */
  readonly resolveHost: ResolveHost | null | undefined
  readonly retentionDays: number
}

function fail(message: string): never {
  throw new AuthwardError('INVALID_OPTIONS', { message: `webhooks: ${message}` })
}

function scheduleOf(schedule: readonly number[] = DEFAULT_SCHEDULE): readonly number[] {
  const bad = schedule.some((seconds) => !Number.isInteger(seconds) || seconds < 1)
  if (schedule.length > 20 || bad) fail('retrySchedule takes up to 20 whole seconds above 0.')
  return [...schedule]
}

function hostsOf(hosts: readonly string[] | undefined): readonly string[] | null {
  if (hosts === undefined) return null
  const lower = hosts.map((host) => host.toLowerCase())
  if (lower.length === 0 || lower.some((host) => !HOST.test(host)))
    fail('allowedHosts must be host names, like example.com.')
  return lower
}

function disableAfterOf(value: number | false = 20): number | null {
  if (value === false) return null
  if (!Number.isInteger(value) || value < 1 || value > 1000)
    fail('disableAfter must be a whole number from 1 to 1000, or false.')
  return value
}

/** Checks the options and fills in defaults. */
export function resolveWebhooks(options: WebhooksOptions = {}): ResolvedWebhooks {
  const maximumEndpoints = options.maximumEndpoints ?? 10
  if (!Number.isInteger(maximumEndpoints) || maximumEndpoints < 1 || maximumEndpoints > 100)
    fail('maximumEndpoints must be a whole number from 1 to 100.')
  const timeout = options.timeout ?? 10_000
  if (!Number.isInteger(timeout) || timeout < 100 || timeout > 30_000)
    fail('timeout must be whole milliseconds from 100 to 30000.')
  const retentionDays = options.retentionDays ?? 30
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 365)
    fail('retentionDays must be a whole number from 1 to 365.')
  if (options.fetch !== undefined && typeof options.fetch !== 'function')
    fail('fetch must be a function.')
  const { resolveHost } = options
  if (resolveHost !== undefined && resolveHost !== null && typeof resolveHost !== 'function')
    fail('resolveHost must be a function or null.')
  return {
    maximumEndpoints,
    retentionDays,
    fetch: options.fetch ?? null,
    resolveHost,
    retrySchedule: scheduleOf(options.retrySchedule),
    timeout,
    allowedHosts: hostsOf(options.allowedHosts),
    allowLocalhost: options.allowLocalhost === true,
    includeClientInfo: options.includeClientInfo === true,
    disableAfter: disableAfterOf(options.disableAfter),
  }
}

/** Whether an endpoint is a local URL that `allowLocalhost` lets through unchecked. */
export function isAllowedLocal(settings: ResolvedWebhooks, url: string): boolean {
  return settings.allowLocalhost && LOCAL.test(url)
}

/** Whether an endpoint URL is allowed: public https, or localhost when turned on. */
export function urlAllowed(settings: ResolvedWebhooks, url: string): boolean {
  if (url.length > 2048) return false
  if (isAllowedLocal(settings, url)) return true
  return isPublicHttpsUrl(url, settings.allowedHosts)
}
