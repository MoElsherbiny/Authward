import type { AuthContext } from '@authward/core'
import type { AuditEvent, ResolvedAuditLog } from './types'

/** Forwards running at once. A receiver this far behind is down, and the rows are stored anyway. */
const MAX_RUNNING = 200

function withTimeout(work: Promise<void>, milliseconds: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer within ${milliseconds} ms`)), milliseconds)
  })
  return Promise.race([work, expired]).finally(() => clearTimeout(timer))
}

/**
 * Hands stored events to the app's `forward` in the background. A slow, hanging or failing
 * receiver costs at most a log line: the caller never waits for it.
 */
export function createForwarder(
  context: AuthContext,
  settings: Pick<ResolvedAuditLog, 'forward' | 'forwardTimeout'>,
): (event: AuditEvent) => void {
  const { forward, forwardTimeout } = settings
  if (!forward) return () => undefined
  let running = 0
  let skipped = 0

  return (event) => {
    if (running >= MAX_RUNNING) {
      if (skipped === 0) context.logger.error('Audit log forward is behind. Skipping events.')
      skipped += 1
      return
    }
    if (skipped > 0) {
      context.logger.error('Audit log forward skipped events. They are still in the log.', {
        skipped,
      })
      skipped = 0
    }
    running += 1
    void context.background('audit log forward', async () => {
      try {
        await withTimeout(Promise.resolve(forward(event)), forwardTimeout)
      } finally {
        running -= 1
      }
    })
  }
}
