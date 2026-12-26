import type { ModelDefinition } from './schema'

/**
 * Removes fields marked `returned: false`, such as token and password hashes, so a
 * record is safe to send to clients.
 */
export function toPublicRecord<T extends object>(
  definition: ModelDefinition,
  record: T,
): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(record)) {
    if (definition.fields[key]?.returned === false) continue
    result[key] = value
  }
  return result
}

/** Turns date strings back into `Date` objects for every `date` field, after JSON. */
export function reviveDates(
  definition: ModelDefinition,
  record: Record<string, unknown>,
): Record<string, unknown> {
  const result = { ...record }
  const dateFields = ['createdAt', 'updatedAt'].concat(
    Object.entries(definition.fields)
      .filter(([, field]) => field.type === 'date')
      .map(([name]) => name),
  )
  for (const name of dateFields) {
    const value = result[name]
    if (typeof value === 'string' || typeof value === 'number') result[name] = new Date(value)
  }
  return result
}
