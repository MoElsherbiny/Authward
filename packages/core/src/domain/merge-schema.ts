import { AuthwardError } from './errors'
import type { FieldDefinition, ModelDefinition, SchemaDescription } from './schema'

/** A schema contribution and who made it, for clear clash messages. */
export interface SchemaSource {
  readonly source: string
  readonly schema: Readonly<Record<string, Partial<ModelDefinition>>>
}

function clash(message: string): AuthwardError {
  return new AuthwardError('INVALID_OPTIONS', { message })
}

const sameField = (a: FieldDefinition | undefined, b: FieldDefinition): boolean =>
  a !== undefined && JSON.stringify(a) === JSON.stringify(b)

function addFields(
  model: string,
  fields: Record<string, FieldDefinition>,
  additions: Readonly<Record<string, FieldDefinition>>,
  source: string,
  owners: Map<string, string>,
): void {
  for (const [field, definition] of Object.entries(additions)) {
    const key = `${model}.${field}`
    const owner = owners.get(key)
    if (owner && sameField(fields[field], definition)) continue
    if (owner) throw clash(`"${source}" and "${owner}" both define the field "${key}".`)
    owners.set(key, source)
    fields[field] = definition
  }
}

function combine(
  model: string,
  existing: ModelDefinition | undefined,
  addition: Partial<ModelDefinition>,
  fields: Record<string, FieldDefinition>,
): ModelDefinition {
  const expires = addition.expires ?? existing?.expires
  const uniques = [...(existing?.uniques ?? []), ...(addition.uniques ?? [])]
  const indexes = [...(existing?.indexes ?? []), ...(addition.indexes ?? [])]
  return {
    modelName: addition.modelName ?? existing?.modelName ?? model,
    fields,
    ...(uniques.length > 0 ? { uniques } : {}),
    ...(indexes.length > 0 ? { indexes } : {}),
    ...(expires === undefined ? {} : { expires }),
  }
}

/**
 * Merges plugin schemas into the core schema. A plugin may add models, or add fields to
 * an existing model. Two sources may share a field only when they define it the same way,
 * such as two plugins adding the same counter; otherwise it is an error that names both.
 */
export function mergeSchemas(
  base: SchemaDescription,
  sources: readonly SchemaSource[],
): SchemaDescription {
  const models: Record<string, ModelDefinition> = { ...base }
  const owners = new Map<string, string>()
  for (const [model, definition] of Object.entries(base)) {
    for (const field of Object.keys(definition.fields)) owners.set(`${model}.${field}`, 'core')
  }

  for (const { source, schema } of sources) {
    for (const [model, addition] of Object.entries(schema)) {
      const fields: Record<string, FieldDefinition> = { ...models[model]?.fields }
      addFields(model, fields, addition.fields ?? {}, source, owners)
      models[model] = combine(model, models[model], addition, fields)
    }
  }
  return models
}
