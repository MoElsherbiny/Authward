import { AuthwardError } from './errors'
import { mergeSchemas, type SchemaSource } from './merge-schema'
import type { FieldDefinition, ModelDefinition, SchemaDescription } from './schema'

/** An extra field you add to the `user` or `session` model. */
export type AdditionalField = Omit<FieldDefinition, 'fieldName'>

/** Custom names for one model's table and columns. */
export interface ModelCustomisation {
  /** The table or collection name. */
  readonly modelName?: string
  /** Column names by field name, for example `{ emailVerified: 'email_verified' }`. */
  readonly fields?: Readonly<Record<string, string>>
}

/** What can change the shape of the schema. */
export interface SchemaCustomisation {
  readonly plugins: readonly SchemaSource[]
  readonly models?: Readonly<Record<string, ModelCustomisation>> | undefined
  readonly additionalFields?: {
    readonly user?: Readonly<Record<string, AdditionalField>> | undefined
    readonly session?: Readonly<Record<string, AdditionalField>> | undefined
  }
}

const COLUMN_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/

function invalid(option: string, message: string): AuthwardError {
  return new AuthwardError('INVALID_OPTIONS', {
    message: `Invalid option "${option}": ${message}`,
  })
}

function rename(model: string, definition: ModelDefinition, custom: ModelCustomisation) {
  const fields: Record<string, FieldDefinition> = { ...definition.fields }
  for (const [field, column] of Object.entries(custom.fields ?? {})) {
    const spec = fields[field]
    const option = `models.${model}.fields.${field}`
    if (!spec) throw invalid(option, `"${model}" has no field called "${field}".`)
    if (!COLUMN_NAME.test(column))
      throw invalid(option, 'use letters, digits and underscores, up to 63 characters.')
    fields[field] = { ...spec, fieldName: column }
  }
  if (custom.modelName !== undefined && !COLUMN_NAME.test(custom.modelName))
    throw invalid(`models.${model}.modelName`, 'use letters, digits and underscores.')
  return { ...definition, modelName: custom.modelName ?? definition.modelName, fields }
}

function extraFieldSources(custom: SchemaCustomisation): SchemaSource[] {
  const sources: SchemaSource[] = []
  for (const model of ['user', 'session'] as const) {
    const fields = custom.additionalFields?.[model]
    if (!fields) continue
    for (const name of Object.keys(fields)) {
      if (!COLUMN_NAME.test(name))
        throw invalid(`${model}.additionalFields.${name}`, 'use letters, digits and underscores.')
    }
    sources.push({ source: `${model}.additionalFields`, schema: { [model]: { fields } } })
  }
  return sources
}

/**
 * Fields a plugin adds to `user` or `session`, such as `role` or `twoFactorEnabled`, are
 * never read from a request body unless the plugin sets `input: true`. Otherwise sign-up
 * and `update-user` would let anyone set them.
 */
function closeInput(source: SchemaSource): SchemaSource {
  const schema: Record<string, Partial<ModelDefinition>> = { ...source.schema }
  for (const model of ['user', 'session'] as const) {
    const definition = schema[model]
    if (!definition?.fields) continue
    const fields: Record<string, FieldDefinition> = {}
    for (const [name, spec] of Object.entries(definition.fields))
      fields[name] = spec.input === undefined ? { ...spec, input: false } : spec
    schema[model] = { ...definition, fields }
  }
  return { ...source, schema }
}

/**
 * Builds the final schema: core models, plugin models, extra user and session fields,
 * then custom table and column names.
 * @throws AuthwardError INVALID_OPTIONS when a name is unknown or unsafe
 */
export function customiseSchema(
  base: SchemaDescription,
  custom: SchemaCustomisation,
): SchemaDescription {
  const plugins = custom.plugins.map(closeInput)
  const merged = mergeSchemas(base, [...plugins, ...extraFieldSources(custom)])
  const result: Record<string, ModelDefinition> = { ...merged }
  for (const [model, settings] of Object.entries(custom.models ?? {})) {
    const definition = result[model]
    if (!definition) throw invalid(`models.${model}`, `there is no model called "${model}".`)
    result[model] = rename(model, definition, settings)
  }
  return result
}
