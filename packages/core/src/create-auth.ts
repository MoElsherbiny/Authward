import { createKeyring } from './crypto/keyring'
import { createIdGenerator, idKindOf } from './crypto/random'
import { customiseSchema } from './domain/customise-schema'
import { AuthwardError } from './domain/errors'
import { coreSchema, type SchemaDescription } from './domain/schema'
import { toTables } from './domain/tables'
import { coreEndpoints } from './endpoints/core-endpoints'
import { createEventBus, withPatience } from './events/event-bus'
import type { EventListener } from './events/types'
import { createApi } from './http/api'
import type { InferApi } from './http/api-types'
import type { Endpoint, EndpointRecord } from './http/endpoint'
import { createHandler, type HandlerDeps } from './http/handler'
import type {
  InferSession,
  InferUser,
  RefineEndpoint,
  UnionToIntersection,
} from './http/infer-types'
import { createLogger, type Logger } from './logger/logger'
import { warnAboutUnknownOptions } from './options/known-options'
import { warnAboutSetup } from './options/setup-warnings'
import type { AuthOptions } from './options/types'
import { resolveOptions } from './options/validate'
import type { AuthPlugin } from './plugins/types'
import { createRateLimiter } from './rate-limit/limiter'
import { rateLimitModel } from './rate-limit/schema'
import { createBackground } from './services/background'
import type { AuthContext } from './services/context'
import { collectHooks } from './services/hook-runner'
import { buildSessionRepository } from './session/build-repository'
import type { SessionData } from './session/session-data'
import { createSessionManager } from './session/session-manager'
import { createDataStore } from './storage/data-store'
import { createInstruments, type Instruments } from './telemetry/instruments'
import { tracedAdapter } from './telemetry/traced-adapter'

/**
 * Endpoints without an index signature. A plugin that adds none is typed `AuthPlugin`, whose
 * record accepts any name: merged in, it would hide every other endpoint's name.
 */
type NamedEndpoints<E> = { readonly [K in keyof E as string extends K ? never : K]: E[K] }

/** The endpoints every plugin in the options adds, merged into one record. */
export type PluginEndpoints<O> = O extends { readonly plugins: readonly (infer P)[] }
  ? UnionToIntersection<
      P extends AuthPlugin<infer E> ? NamedEndpoints<E> : never
    > extends infer R extends EndpointRecord
    ? R
    : Record<never, never>
  : Record<never, never>

/** The values `session.extend` adds to `getSession`, or nothing when it is not set. */
export type SessionExtras<O> = O extends {
  readonly session: { readonly extend: (...args: never[]) => infer R }
}
  ? Awaited<R>
  : Record<never, never>

/** `getSession` with the values `session.extend` adds. */
type GetSessionEndpoint<O> =
  typeof coreEndpoints.getSession extends Endpoint<infer P, infer M, infer B, infer Q, unknown>
    ? Endpoint<P, M, B, Q, (SessionData & SessionExtras<O>) | null>
    : never

type CoreEndpoints<O> = O extends { readonly session: { readonly extend: unknown } }
  ? Omit<typeof coreEndpoints, 'getSession'> & { readonly getSession: GetSessionEndpoint<O> }
  : typeof coreEndpoints

type DeclaredEndpoints<O> = CoreEndpoints<O> & PluginEndpoints<O>

/**
 * Every endpoint of an Authward instance: core endpoints plus plugin endpoints, with the
 * extra user and session fields of the options in their types.
 */
export type AuthEndpoints<O> = {
  readonly [K in keyof DeclaredEndpoints<O>]: RefineEndpoint<DeclaredEndpoints<O>[K], O>
}

/** What `createAuth` returns. */
export interface Auth<O extends AuthOptions = AuthOptions> {
  /** The Web-standard handler. Mount it on your framework's auth route. */
  readonly handler: (request: Request) => Promise<Response>
  /** Every endpoint as a typed server function. Same results as over HTTP. */
  readonly api: InferApi<AuthEndpoints<O>>
  /** The options you passed. */
  readonly options: O
  /** The shared context, ready once plugin `init` functions have run. */
  readonly $context: Promise<AuthContext>
  /** Every model with plugin fields merged, for the CLI and adapters. */
  readonly schema: SchemaDescription
  /**
   * Types only, empty at run time: `typeof auth.$Infer.User` and `typeof auth.$Infer.Session`
   * include plugin fields and your `additionalFields`.
   */
  readonly $Infer: { readonly User: InferUser<O>; readonly Session: InferSession<O> }
}

function eventListeners(
  onEvent: EventListener | undefined,
  plugins: readonly AuthPlugin[],
  instruments: Instruments,
  logger: Logger,
): EventListener[] {
  const listeners = plugins.flatMap((plugin) => (plugin.onEvent ? [plugin.onEvent] : []))
  // The app's listener goes last, so it can't delay what plugins do about the event.
  return [instruments.onEvent, ...listeners, ...(onEvent ? [withPatience(onEvent, logger)] : [])]
}

function collectEndpoints(plugins: readonly AuthPlugin[]): EndpointRecord {
  const endpoints: Record<string, EndpointRecord[string]> = { ...coreEndpoints }
  for (const plugin of plugins) Object.assign(endpoints, plugin.endpoints)
  return endpoints
}

/**
 * Creates an Authward instance. Options are checked straight away, so a bad setup
 * fails at start-up with a message that names the option.
 * @example
 * export const auth = createAuth({ database: memoryAdapter() })
 * export default { fetch: auth.handler }
 * @throws AuthwardError INVALID_OPTIONS
 */
export function createAuth<const O extends AuthOptions>(options: O): Auth<O> {
  const resolved = resolveOptions(
    options,
    Object.keys(coreEndpoints),
    Object.values(coreEndpoints).map((endpoint) => endpoint.path),
  )
  const schema = customiseSchema(coreSchema, {
    plugins: [
      ...(resolved.rateLimit.storage === 'database'
        ? [{ source: 'rateLimit', schema: rateLimitModel }]
        : []),
      ...resolved.plugins
        .filter((plugin) => plugin.schema)
        .map((plugin) => ({ source: plugin.id, schema: plugin.schema ?? {} })),
    ],
    models: options.models,
    additionalFields: {
      user: options.user?.additionalFields,
      session: options.session?.additionalFields,
    },
  })
  const sessionModel = schema.session
  if (!sessionModel) throw new AuthwardError('INTERNAL_ERROR')
  const generateId = createIdGenerator(resolved.generateId)
  resolved.adapter.setup?.({
    tables: toTables(schema),
    ids: idKindOf(resolved.generateId),
  })
  const now = (): Date => new Date()
  const logger = createLogger(options.logger)
  warnAboutUnknownOptions(options, logger)
  warnAboutSetup(options, resolved, logger)
  const instruments = createInstruments(options.telemetry)
  const tracer = options.telemetry?.tracer
  const adapter =
    tracer && options.telemetry?.traceDatabase !== false
      ? tracedAdapter(resolved.adapter, tracer)
      : resolved.adapter
  const store = createDataStore({
    adapter,
    schema,
    hooks: options.databaseHooks ?? {},
    generateId,
    now,
  })
  const context: AuthContext = {
    options,
    resolved,
    appName: resolved.appName,
    baseURL: resolved.baseURL,
    basePath: resolved.basePath,
    trustedOrigins: resolved.trustedOrigins,
    adapter,
    store,
    sessions: createSessionManager({
      repository: buildSessionRepository(resolved, store, sessionModel, generateId, now),
      settings: resolved.session,
      now,
      model: sessionModel,
      initialFields: options.session?.initialFields,
    }),
    schema,
    logger,
    events: createEventBus(
      eventListeners(options.onEvent, resolved.plugins, instruments, logger),
      logger,
      () => context,
    ),
    keyring: createKeyring(resolved.secret, resolved.previousSecrets),
    generateId,
    background: createBackground(options.advanced?.waitUntil, logger),
    now,
  }
  const hooks = collectHooks(options.hooks, resolved.plugins)

  const initializedPlugins = new Set<number>()
  let initialized: Promise<HandlerDeps> | undefined
  const ready = (): Promise<HandlerDeps> => {
    initialized ??= (async () => {
      for (const [index, plugin] of resolved.plugins.entries()) {
        if (initializedPlugins.has(index)) continue
        await plugin.init?.(context)
        initializedPlugins.add(index)
      }
      return { context, hooks, limiter: createRateLimiter(context), instruments }
    })().catch((error: unknown) => {
      initialized = undefined
      throw error
    })
    return initialized
  }

  const endpoints = collectEndpoints(resolved.plugins)
  return {
    handler: createHandler(endpoints, ready),
    api: createApi(endpoints, ready) as unknown as InferApi<AuthEndpoints<O>>,
    options,
    get $context() {
      return ready().then((deps) => deps.context)
    },
    schema,
    $Infer: {} as Auth<O>['$Infer'],
  }
}
