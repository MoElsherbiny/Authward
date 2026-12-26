import { AuthwardError, type ErrorIssue } from '../domain/errors'
import { coreSchema, type FieldDefinition } from '../domain/schema'
import type { AuthContext } from '../services/context'

const MAX_TEXT = 10_000

function readDate(value: unknown): { ok: boolean; value?: unknown } {
  if (!(value instanceof Date) && typeof value !== 'string' && typeof value !== 'number')
    return { ok: false }
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? { ok: false } : { ok: true, value: date }
}

/** Checks one value against its field type. Dates may come as text or a number. */
export function readField(spec: FieldDefinition, value: unknown): { ok: boolean; value?: unknown } {
  switch (spec.type) {
    case 'string':
      return typeof value === 'string' && value.length <= MAX_TEXT
        ? { ok: true, value }
        : { ok: false }
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
        ? { ok: true, value }
        : { ok: false }
    case 'boolean':
      return typeof value === 'boolean' ? { ok: true, value } : { ok: false }
    case 'date':
      return readDate(value)
    default:
      return { ok: true, value }
  }
}

function checkField(
  name: string,
  spec: FieldDefinition,
  value: unknown,
  partial: boolean,
): { issue?: ErrorIssue; value?: unknown } {
  const required = spec.required !== false
  // An update may clear an optional field; leaving a field out of an update keeps it.
  if (partial && value === null)
    return required ? { issue: { path: ['body', name], message: 'Required' } } : { value: null }
  if (value === undefined || value === null) {
    const needed = !partial && required && spec.defaultValue === undefined
    return needed ? { issue: { path: ['body', name], message: 'Required' } } : {}
  }
  const read = readField(spec, value)
  return read.ok
    ? { value: read.value }
    : { issue: { path: ['body', name], message: `Expected a ${spec.type}` } }
}

/**
 * Reads the extra user fields that sign-up accepts. Core fields and fields with
 * `input: false` are never taken from the body, so clients cannot set `emailVerified`
 * or a server-only field such as `role`. With `partial`, missing fields are skipped, for
 * an update that changes only some of them, and `null` clears an optional field.
 * @throws AuthwardError VALIDATION_ERROR naming every bad or missing field
 */
export function readAdditionalInput(
  context: AuthContext,
  body: Readonly<Record<string, unknown>>,
  partial = false,
): Record<string, unknown> {
  const fields = context.schema.user?.fields ?? {}
  const core = coreSchema.user?.fields ?? {}
  const values: Record<string, unknown> = {}
  const issues: ErrorIssue[] = []
  for (const [name, spec] of Object.entries(fields)) {
    if (name in core || spec.input === false) continue
    const result = checkField(name, spec, body[name], partial)
    if (result.issue) issues.push(result.issue)
    else if (result.value !== undefined) values[name] = result.value
  }
  if (issues.length > 0) throw new AuthwardError('VALIDATION_ERROR', { issues })
  return values
}
