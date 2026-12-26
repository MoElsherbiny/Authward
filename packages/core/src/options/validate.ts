import type { IdStrategy } from '../crypto/random'
import type { AuthPlugin } from '../plugins/types'
import type { Adapter } from '../storage/adapter'
import { fail } from './fail'
import { checkPluginOrder } from './plugin-order'
import { resolvePreviousSecrets, resolveSecret } from './secret'
import type { AuthOptions, ResolvedOptions } from './types'
import { resolveAccountSettings } from './validate-email-password'
import { resolveRateLimit } from './validate-rate-limit'
import { resolveSessionSettings } from './validate-session'
import { resolveSocialSettings } from './validate-social'
import { resolveUrls } from './validate-urls'

const DEFAULT_BASE_PATH = '/api/auth'
const DEFAULT_MAX_BODY = 1024 * 1024
const MAX_BODY_LIMIT = 10 * 1024 * 1024
const ADAPTER_METHODS = [
  'create',
  'findOne',
  'findMany',
  'update',
  'updateMany',
  'delete',
  'deleteMany',
  'count',
]

function resolveBasePath(basePath: string | undefined): string {
  const value = basePath ?? DEFAULT_BASE_PATH
  if (!value.startsWith('/')) fail('basePath', 'it must start with "/".')
  if (value.length > 1 && value.endsWith('/')) fail('basePath', 'remove the trailing "/".')
  return value === '/' ? '' : value
}

function resolveAdapter(database: AuthOptions['database'] | undefined): Adapter {
  if (database === undefined)
    fail('database', 'pass a database adapter, for example memoryAdapter().')
  const adapter = typeof database === 'function' ? database() : database
  const missing = ADAPTER_METHODS.filter(
    (method) => typeof (adapter as unknown as Record<string, unknown>)[method] !== 'function',
  )
  if (missing.length > 0) fail('database', `the adapter is missing ${missing.join(', ')}.`)
  return adapter
}

function resolvePlugins(
  plugins: readonly AuthPlugin[] | undefined,
  coreNames: readonly string[],
): AuthPlugin[] {
  const ids = new Set<string>()
  const names = new Map<string, string>(coreNames.map((name) => [name, 'core']))
  for (const [index, plugin] of (plugins ?? []).entries()) {
    if (!plugin || typeof plugin.id !== 'string' || plugin.id === '')
      fail(`plugins[${index}]`, 'every plugin needs an id.')
    if (ids.has(plugin.id)) fail(`plugins[${index}]`, `the id "${plugin.id}" is used twice.`)
    ids.add(plugin.id)
    for (const name of Object.keys(plugin.endpoints ?? {})) {
      const owner = names.get(name)
      if (owner)
        fail(`plugins[${index}]`, `"${plugin.id}" and "${owner}" both add the endpoint "${name}".`)
      names.set(name, plugin.id)
    }
  }
  checkPluginOrder(plugins ?? [])
  return [...(plugins ?? [])]
}

const pathsOf = (plugin: AuthPlugin): string[] =>
  Object.values(plugin.endpoints ?? {}).map((endpoint) => endpoint.path)

function resolveMaxBodySize(size: number | undefined): number {
  if (size === undefined) return DEFAULT_MAX_BODY
  if (!Number.isInteger(size) || size <= 0 || size > MAX_BODY_LIMIT) {
    fail('advanced.maxBodySize', `use a whole number of bytes from 1 to ${MAX_BODY_LIMIT}.`)
  }
  return size
}

function resolveGenerateId(strategy: IdStrategy | undefined): IdStrategy {
  if (strategy === undefined) return 'random'
  if (
    strategy === 'random' ||
    strategy === 'uuid' ||
    strategy === 'serial' ||
    strategy === false ||
    typeof strategy === 'function'
  )
    return strategy
  return fail('advanced.generateId', 'use "random", "uuid", "serial" or a function.')
}

function checkLoggerLevel(level: string | undefined): void {
  if (level === undefined) return
  if (!['debug', 'info', 'warn', 'error'].includes(level))
    fail('logger.level', 'use debug, info, warn or error.')
}

function checkObservability(options: AuthOptions): void {
  const format = options.logger?.format
  if (format !== undefined && format !== 'pretty' && format !== 'json')
    fail('logger.format', 'use "pretty" or "json".')
  const header = options.advanced?.requestIdHeader
  if (header !== undefined && header !== false && !/^[a-z0-9-]{1,64}$/i.test(header))
    fail('advanced.requestIdHeader', 'use a header name such as "x-request-id", or false.')
}

/**
 * Validates options at start-up and fills in defaults. Every message names the option
 * that is wrong, so a bad setup fails fast and clearly.
 * @throws AuthwardError with code INVALID_OPTIONS
 */
export function resolveOptions(
  options: AuthOptions,
  coreEndpointNames: readonly string[],
  corePaths: readonly string[] = [],
): ResolvedOptions {
  if (typeof options !== 'object' || options === null) fail('options', 'pass an options object.')
  checkLoggerLevel(options.logger?.level)
  checkObservability(options)
  const plugins = resolvePlugins(options.plugins, coreEndpointNames)
  if (options.onEvent !== undefined && typeof options.onEvent !== 'function')
    fail('onEvent', 'pass a function.')
  const urls = resolveUrls(options)
  const resolved: ResolvedOptions = {
    appName: options.appName ?? 'Authward',
    secret: resolveSecret(options.secret),
    previousSecrets: resolvePreviousSecrets(options.previousSecrets),
    ...urls,
    basePath: resolveBasePath(options.basePath),
    adapter: resolveAdapter(options.database),
    plugins,
    generateId: resolveGenerateId(options.advanced?.generateId),
    maxBodySize: resolveMaxBodySize(options.advanced?.maxBodySize),
    rateLimit: resolveRateLimit(options.rateLimit, plugins, options.secondaryStorage),
    ...resolveSessionSettings(options, urls.baseURL),
    ...resolveAccountSettings(options),
    ...resolveSocialSettings(options, plugins),
  }
  const paths = [...corePaths, ...plugins.flatMap(pathsOf)]
  for (const plugin of plugins) plugin.validate?.(resolved, paths)
  return resolved
}
