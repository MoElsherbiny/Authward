import type { Logger } from '../logger/logger'
import type { AuthContext } from '../services/context'
import type { AuthEvent, EventListener } from './types'

/** How long a request waits for the app's own `onEvent`, in milliseconds. */
const APP_LISTENER_WAIT = 5000

/**
 * Sends events to every listener: plugins first, then the `onEvent` option. Each listener is
 * tried once, so an event is a notice, not a guarantee. A plugin whose security depends on a
 * change must also check the stored state when it reads it.
 */
export interface EventBus {
  /** Waits for every listener. A listener that throws is logged and skipped. */
  emit(event: AuthEvent, context?: AuthContext): Promise<void>
}

/**
 * Wraps the app's listener so a slow or hanging one can't hold up sign-ins for ever. The
 * listener keeps running; only the wait for it ends.
 */
export function withPatience(
  listener: EventListener,
  logger: Logger,
  wait: number = APP_LISTENER_WAIT,
): EventListener {
  return async (event, context) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<'late'>((resolve) => {
      timer = setTimeout(() => resolve('late'), wait)
    })
    // Both outcomes are values here, so an error after the wait can't go unhandled.
    const work = (async () => listener(event, context))().then(
      () => ({ error: undefined }),
      (error: unknown) => ({ error: error ?? new Error('The listener failed.') }),
    )
    const outcome = await Promise.race([work, late]).finally(() => clearTimeout(timer))
    if (outcome === 'late') logger.warn(`onEvent is still busy with "${event.type}". Moving on.`)
    else if (outcome.error !== undefined) throw outcome.error
  }
}

/** Creates the event bus. Listeners run in order, one at a time. */
export function createEventBus(
  listeners: readonly EventListener[],
  logger: Logger,
  getContext?: () => AuthContext,
): EventBus {
  return {
    async emit(event, context) {
      const resolved = context ?? getContext?.()
      for (const listener of listeners) {
        try {
          await listener(event, resolved)
        } catch (error) {
          logger.error(`Event listener failed for "${event.type}"`, error)
        }
      }
    },
  }
}
