import type { AuthBridge } from './bridge'
import type { DashboardData } from './data'
import type { Admin } from './guard'
import type { Frame } from './layout'

/** Everything a page reads from: the request, the admin, Authward and the store. */
export interface View {
  readonly url: URL
  readonly base: string
  readonly admin: Admin
  readonly bridge: AuthBridge
  readonly data: DashboardData
  readonly now: Date
  readonly frame: (tab: string) => Frame
  readonly canViewUserSessions: (userId: string) => Promise<boolean>
}

/** A whole number from the query, kept between `min` and `max`. */
export function offsetOf(url: URL, max = 1_000_000): number {
  const value = Number(url.searchParams.get('offset') ?? 0)
  return Number.isInteger(value) && value >= 0 ? Math.min(value, max) : 0
}

/** Short text from the query, trimmed, or `undefined` when empty or too long. */
export function textOf(url: URL, name: string, max = 255): string | undefined {
  const value = url.searchParams.get(name)?.trim()
  return value && value.length <= max ? value : undefined
}
