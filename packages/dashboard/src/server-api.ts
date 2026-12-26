import { type AuthContext, isAuthwardError } from '@authward/core'
import type { ActionResult } from './actions'
import { type Admin, allows } from './guard'

/**
 * The server functions of optional plugins. They run no permission check of their own, so
 * every caller checks the admin's role first.
 */
export class ServerApi {
  constructor(private readonly api: object | undefined) {}

  /** Whether `auth.api[name]` is a callable server function. */
  has(name: string): boolean {
    return typeof (this.api ? Reflect.get(this.api, name) : undefined) === 'function'
  }

  /** Calls `auth.api[name]`, or answers `null` when its plugin is not installed. */
  async call<T>(name: string, input: Record<string, unknown>): Promise<T | null> {
    const run: unknown = this.api ? Reflect.get(this.api, name) : undefined
    if (typeof run !== 'function') return null
    return (await run(input)) as T
  }
}

/** What the server actions and the export need of a request. */
export interface ServerRun {
  readonly request: Request
  readonly url: URL
  readonly context: AuthContext
  readonly server: ServerApi
}

/** The code of an expected refusal. Anything else goes on to the 500 page. */
function codeOf(error: unknown): string {
  if (isAuthwardError(error) && error.status < 500) return error.code
  throw error
}

async function verifyLog({ server }: ServerRun, base: string): Promise<ActionResult> {
  const location = `${base}/audit-log`
  const result = await server.call<{ valid: boolean }>('verifyAuditLog', { query: {} })
  if (!result) return { location, error: 'NOT_FOUND' }
  return result.valid ? { location, done: 'log-valid' } : { location, error: 'AUDIT_LOG_INVALID' }
}

async function replay(
  { server, context, request }: ServerRun,
  admin: Admin,
  base: string,
  form: URLSearchParams,
): Promise<ActionResult> {
  const location = `${base}/webhooks`
  const id = form.get('deliveryId') ?? ''
  const row = await context.store.findOne<{ endpointId: string }>('webhookDelivery', [
    { field: 'id', value: id },
  ])
  const endpoint = await context.store.findOne<{ organizationId: string | null }>(
    'webhookEndpoint',
    [{ field: 'id', value: row?.endpointId ?? '' }],
  )
  if (!endpoint) return { location, error: 'WEBHOOK_NOT_FOUND' }
  try {
    const { organizationId } = endpoint
    const body = { id, actorId: admin.id, ...(organizationId ? { organizationId } : {}) }
    await server.call('replayWebhookDelivery', { body, headers: request.headers })
    return { location, done: 'replayed' }
  } catch (error) {
    return { location, error: codeOf(error) }
  }
}

/** Runs an action that has no admin route, or returns `null` for any other name. */
export async function runServerAction(
  run: ServerRun,
  admin: Admin,
  base: string,
  name: string,
  form: URLSearchParams,
): Promise<ActionResult | null> {
  const denied = (page: string): ActionResult => ({
    location: `${base}${page}`,
    error: 'ADMIN_PERMISSION_DENIED',
  })
  if (name === 'verify-log')
    return allows(admin, 'audit-log:read') ? verifyLog(run, base) : denied('/audit-log')
  if (name !== 'replay-delivery') return null
  if (!(allows(admin, 'webhook:replay') && run.context.schema.webhookDelivery))
    return denied('/webhooks')
  return replay(run, admin, base, form)
}
