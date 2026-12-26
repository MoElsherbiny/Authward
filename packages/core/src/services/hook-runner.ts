import { pathMatches } from '../http/path-match'
import type { AuthPlugin, PluginHook } from '../plugins/types'
import type { AfterHook, BeforeHook, EndpointHooks, HookContext } from './hooks'

/** The endpoint hooks of the options and every plugin, in the order they run. */
export interface HookSet {
  readonly before: readonly PluginHook<BeforeHook>[]
  readonly after: readonly PluginHook<AfterHook>[]
}

const always = (): boolean => true

const firstOnTop = <H>(hooks: PluginHook<H>[]): PluginHook<H>[] => [
  ...hooks.filter((hook) => hook.first),
  ...hooks.filter((hook) => !hook.first),
]

/**
 * Collects hooks: those marked `first`, then the options hooks, then plugin hooks in plugin
 * order.
 */
export function collectHooks(
  hooks: EndpointHooks | undefined,
  plugins: readonly AuthPlugin[],
): HookSet {
  const before: PluginHook<BeforeHook>[] = hooks?.before
    ? [{ matcher: always, handler: hooks.before }]
    : []
  const after: PluginHook<AfterHook>[] = hooks?.after
    ? [{ matcher: always, handler: hooks.after }]
    : []
  for (const plugin of plugins) {
    for (const entry of plugin.middlewares ?? [])
      before.push({
        matcher: (ctx) => pathMatches(entry.path, ctx.path),
        handler: entry.middleware,
      })
    before.push(...(plugin.hooks?.before ?? []))
    after.push(...(plugin.hooks?.after ?? []))
  }
  return { before: firstOnTop(before), after: firstOnTop(after) }
}

/** Runs before hooks in order. Each may replace the body or query for the next. */
export async function runBeforeHooks(hooks: HookSet, ctx: HookContext): Promise<HookContext> {
  let current = ctx
  for (const hook of hooks.before) {
    if (!hook.matcher(current)) continue
    const override = await hook.handler(current)
    if (override) {
      current = {
        ...current,
        ...('body' in override ? { body: override.body } : {}),
        ...('query' in override ? { query: override.query } : {}),
      }
    }
  }
  return current
}

/** Runs after hooks in order. Each may replace the result for the next. */
export async function runAfterHooks(
  hooks: HookSet,
  ctx: HookContext,
  result: unknown,
  responseHeaders: Headers = new Headers(),
): Promise<unknown> {
  let current = result
  for (const hook of hooks.after) {
    if (!hook.matcher(ctx)) continue
    const replaced = await hook.handler({ ...ctx, result: current, responseHeaders })
    if (replaced !== undefined) current = replaced
  }
  return current
}
