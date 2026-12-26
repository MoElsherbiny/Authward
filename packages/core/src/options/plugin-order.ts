import type { AuthPlugin } from '../plugins/types'
import { fail } from './fail'

/**
 * Checks the order each plugin declares with `runsAfter` and `runsBefore`. The array is not
 * sorted for the app, because the order is also how it picks the first challenge method.
 * @throws AuthwardError INVALID_OPTIONS naming both plugins
 */
export function checkPluginOrder(plugins: readonly AuthPlugin[]): void {
  const position = new Map(plugins.map((plugin, index) => [plugin.id, index]))
  for (const [index, plugin] of plugins.entries()) {
    for (const id of plugin.runsAfter ?? [])
      if ((position.get(id) ?? -1) > index)
        fail('plugins', `list "${plugin.id}" after "${id}". They run in the order you list them.`)
    for (const id of plugin.runsBefore ?? [])
      if ((position.get(id) ?? plugins.length) < index)
        fail('plugins', `list "${plugin.id}" before "${id}". They run in the order you list them.`)
  }
}
