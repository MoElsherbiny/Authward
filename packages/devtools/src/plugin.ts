import {
  type AuthContext,
  type AuthPlugin,
  AuthwardError,
  createEndpoint,
  type Endpoint,
  requireSession,
} from '@authward/core'
import { recentEvents } from './recent-events'
import type { DevtoolsOptions, DevtoolsState } from './types'

const DEFAULT_EVENTS = 50
const MAX_EVENTS = 500

/** The devtools endpoints. */
export type DevtoolsEndpoints = {
  readonly devtoolsState: Endpoint<'/devtools/state', 'GET', undefined, undefined, DevtoolsState>
}

function nodeEnv(): string | undefined {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env
  return env?.NODE_ENV
}

function eventLimit(value: number | undefined): number {
  if (value === undefined) return DEFAULT_EVENTS
  if (!Number.isInteger(value) || value < 1 || value > MAX_EVENTS)
    throw new AuthwardError('INVALID_OPTIONS', {
      message: `devtools: maxEvents must be a whole number from 1 to ${MAX_EVENTS}.`,
    })
  return value
}

function settingsOf(context: AuthContext): DevtoolsState['settings'] {
  const { resolved } = context
  return {
    basePath: context.basePath,
    baseURL: context.baseURL ?? null,
    rateLimit: resolved.rateLimit.enabled,
    cookiePrefix: resolved.cookies.prefix,
    secureCookies: resolved.cookies.secure ?? null,
  }
}

/**
 * Serves `GET /devtools/state` for the browser panel from `@authward/devtools/panel`:
 * the signed-in user's session, the active plugins, a few settings and that user's latest
 * security events. It is on only when `NODE_ENV` is `development`, unless you pass
 * `enabled`. Each person sees only their own session and events, never anyone else's, and
 * no secret, token or password hash is ever included.
 * @example
 * plugins: [devtools()]
 */
export function devtools(options: DevtoolsOptions = {}): AuthPlugin<DevtoolsEndpoints> {
  const enabled = options.enabled ?? nodeEnv() === 'development'
  const recent = recentEvents(eventLimit(options.maxEvents))
  /** The current configuration, plugins and session, for the devtools panel. Off in production. */
  const devtoolsState: DevtoolsEndpoints['devtoolsState'] = createEndpoint(
    '/devtools/state',
    { method: 'GET' },
    async (ctx): Promise<DevtoolsState> => {
      if (!enabled) throw new AuthwardError('NOT_FOUND')
      const { session, user } = await requireSession(ctx)
      ctx.setHeader('cache-control', 'no-store')
      return {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          emailVerified: user.emailVerified,
        },
        session: {
          id: session.id,
          createdAt: new Date(session.createdAt).toISOString(),
          expiresAt: new Date(session.expiresAt).toISOString(),
          ipAddress: session.ipAddress ?? null,
          userAgent: session.userAgent ?? null,
        },
        plugins: ctx.context.resolved.plugins.map((plugin) => plugin.id),
        settings: settingsOf(ctx.context),
        events: recent.list(user.id),
      }
    },
  )
  return {
    id: 'devtools',
    endpoints: { devtoolsState },
    init(context) {
      if (options.enabled === true && nodeEnv() === 'production') {
        context.logger.warn(
          'devtools plugin is enabled in production. Disable it outside development.',
        )
      }
    },
    onEvent(event) {
      if (enabled) recent.add(event)
    },
    rateLimit: [{ path: '/devtools/state', window: 60, max: 60 }],
  }
}
