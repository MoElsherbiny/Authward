import type { AuthEvent } from '@authward/core'
import type { DevtoolsEvent } from './types'

/** Users whose events are kept at once. The oldest user's list goes first. */
const MAX_USERS = 1000

/** Events that purge all buffered PII for the user instead of being appended. */
const PURGE_EVENTS: ReadonlySet<string> = new Set(['user.deleted', 'user.erased'])

/** A small in-memory record of each user's latest events, for the panel. */
export interface RecentEvents {
  add(event: AuthEvent): void
  list(userId: string): DevtoolsEvent[]
}

function toPanel(event: AuthEvent): DevtoolsEvent {
  const byOther = Boolean(event.actorId && event.actorId !== event.userId)
  return {
    type: event.type,
    at: event.at.toISOString(),
    ipAddress: byOther ? null : event.ipAddress,
    userAgent: byOther ? null : event.userAgent,
  }
}

/** Keeps at most `perUser` events for each user, and at most 1000 users. */
export function recentEvents(perUser: number): RecentEvents {
  const byUser = new Map<string, DevtoolsEvent[]>()
  return {
    add(event) {
      if (!event.userId) return
      if (PURGE_EVENTS.has(event.type)) {
        byUser.delete(event.userId)
        return
      }
      const list = byUser.get(event.userId) ?? []
      byUser.delete(event.userId)
      list.unshift(toPanel(event))
      list.length = Math.min(list.length, perUser)
      byUser.set(event.userId, list)
      const oldest = byUser.keys().next().value
      if (byUser.size > MAX_USERS && oldest !== undefined) byUser.delete(oldest)
    },
    list(userId) {
      return [...(byUser.get(userId) ?? [])]
    },
  }
}
