import { createEndpoint, type Endpoint } from '../http/endpoint'
import { jsonResponse } from '../http/response'
import type { AuthContext } from '../services/context'

/** One dependency's state in the readiness answer. */
export type CheckState = 'ok' | 'failed'

/** What `GET /ready` answers, with status 200 when ready and 503 when not. */
export interface ReadyResult {
  readonly status: 'ready' | 'unavailable'
  readonly checks: Readonly<Record<string, CheckState>>
}

const TIMEOUT_MS = 3000

async function within(
  context: AuthContext,
  name: string,
  work: () => Promise<unknown>,
): Promise<CheckState> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), TIMEOUT_MS)
  })
  try {
    await Promise.race([work(), timeout])
    return 'ok'
  } catch (error) {
    context.logger.warn(`Readiness check "${name}" failed`, error)
    return 'failed'
  } finally {
    clearTimeout(timer)
  }
}

async function runChecks(context: AuthContext): Promise<Record<string, CheckState>> {
  const checks: Record<string, CheckState> = {
    // One row at most, with no condition, so the check stays cheap on large tables.
    database: await within(context, 'database', () =>
      context.store.findMany('session', { limit: 1 }),
    ),
  }
  const storage = context.options.secondaryStorage
  if (storage)
    checks.secondaryStorage = await within(context, 'secondaryStorage', async () =>
      storage.get('authward:ready'),
    )
  return checks
}

/**
 * `GET /ready`: a readiness check for load balancers. It answers 200 when the database
 * (and secondary storage, if set) respond within 3 seconds, and 503 when not. It names
 * which check failed and never says why; the reason goes to the server log.
 * Use `GET /ok` for liveness, as it touches nothing.
 */
export const ready: Endpoint<'/ready', 'GET', undefined, undefined, ReadyResult> = createEndpoint(
  '/ready',
  { method: 'GET' },
  async (ctx): Promise<ReadyResult> => {
    const checks = await runChecks(ctx.context)
    const failed = Object.entries(checks).filter(([, state]) => state === 'failed')
    if (failed.length === 0) return { status: 'ready', checks }
    const body: ReadyResult = { status: 'unavailable', checks }
    return jsonResponse(body, 503) as unknown as ReadyResult
  },
)
