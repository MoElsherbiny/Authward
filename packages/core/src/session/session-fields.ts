import { readField } from '../credentials/additional-input'
import { AuthwardError, type ErrorIssue } from '../domain/errors'
import { coreSchema, type FieldDefinition, type ModelDefinition } from '../domain/schema'

type Values = Readonly<Record<string, unknown>>

const isExtra = (name: string): boolean => !Object.hasOwn(coreSchema.session?.fields ?? {}, name)

/** The extra values of a session, without the built-in columns, to carry to its successor. */
export function extraSessionValues(model: ModelDefinition, session: object): Values {
  const names = Object.keys(model.fields).filter(isExtra)
  const row = session as Values
  return Object.fromEntries(names.flatMap((n) => (row[n] === undefined ? [] : [[n, row[n]]])))
}

function checkValue(
  spec: FieldDefinition | undefined,
  value: unknown,
): { readonly value: unknown } | { readonly problem: string } {
  if (!spec) return { problem: 'This session field cannot be set here.' }
  if (value === null) return spec.required === false ? { value } : { problem: 'Required' }
  const read = readField(spec, value)
  return read.ok ? { value: read.value } : { problem: `Expected a ${spec.type}` }
}

/**
 * Checks values for extra session fields: each must be a field you or a plugin added, with the
 * right type. `null` clears an optional field.
 * @param fromClient also refuses fields that are not marked `input: true`
 * @throws AuthwardError VALIDATION_ERROR naming every bad field
 */
export function checkSessionValues(
  model: ModelDefinition,
  values: Values,
  fromClient = false,
): Record<string, unknown> {
  const issues: ErrorIssue[] = []
  const checked: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) continue
    const spec = Object.hasOwn(model.fields, name) && isExtra(name) ? model.fields[name] : undefined
    const allowed = spec && (!fromClient || spec.input === true) ? spec : undefined
    const read = checkValue(allowed, value)
    if ('problem' in read) issues.push({ path: ['body', name], message: read.problem })
    else checked[name] = read.value
  }
  if (issues.length > 0) throw new AuthwardError('VALIDATION_ERROR', { issues })
  return checked
}
