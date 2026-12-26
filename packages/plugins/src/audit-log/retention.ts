import { AuthwardError } from '@authward/core'
import type { AuditLogOptions, ResolvedAuditLog, RetentionRule } from './types'

const DAY = 86_400_000
const MAX_DAYS = 36_500

const invalid = (text: string): AuthwardError =>
  new AuthwardError('BAD_REQUEST', { message: `Invalid option auditLog.${text}` })

function checkDays(name: string, days: number): number {
  if (!Number.isFinite(days) || days <= 0 || days > MAX_DAYS)
    throw invalid(`${name}: use a number of days from 1 to ${MAX_DAYS}.`)
  return days
}

function checkTimeout(milliseconds: number): number {
  if (!Number.isInteger(milliseconds) || milliseconds < 100 || milliseconds > 30_000)
    throw invalid('forwardTimeout: use whole milliseconds from 100 to 30000.')
  return milliseconds
}

function toRule([key, days]: [string, number]): RetentionRule {
  const prefix = key.endsWith('*')
  const match = prefix ? key.slice(0, -1) : key
  if (match === '' || match.includes('*'))
    throw invalid(`retention: "${key}" must be a type or end in one "*".`)
  return { match, prefix, days: checkDays(`retention["${key}"]`, days) }
}

/** Exact types first, then longer prefixes before shorter ones. */
function bySpecificity(a: RetentionRule, b: RetentionRule): number {
  if (a.prefix !== b.prefix) return a.prefix ? 1 : -1
  return b.match.length - a.match.length
}

/** Fills in defaults and checks the options. */
export function resolveAuditLog(options: AuditLogOptions): ResolvedAuditLog {
  return {
    retentionDays: checkDays('retentionDays', options.retentionDays ?? 90),
    retention: Object.entries(options.retention ?? {})
      .map(toRule)
      .sort(bySpecificity),
    events: options.events ? new Set(options.events) : null,
    forward: options.forward,
    forwardTimeout: checkTimeout(options.forwardTimeout ?? 5_000),
  }
}

/** When an event of this type expires, from the most specific matching rule. */
export function expiryFor(settings: ResolvedAuditLog, type: string, at: Date): Date {
  const rule = settings.retention.find((item) =>
    item.prefix ? type.startsWith(item.match) : type === item.match,
  )
  return new Date(at.getTime() + (rule?.days ?? settings.retentionDays) * DAY)
}
