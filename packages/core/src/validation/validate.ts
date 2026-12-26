import { AuthwardError, type ErrorIssue } from '../domain/errors'
import type { StandardIssue, StandardSchemaV1 } from './standard-schema'

function toPath(issue: StandardIssue): (string | number)[] {
  return (issue.path ?? []).map((segment) => {
    const key = typeof segment === 'object' ? segment.key : segment
    return typeof key === 'number' ? key : String(key)
  })
}

/**
 * Validates a value against a Standard Schema.
 * @param where names the input in messages, for example `body`
 * @throws AuthwardError `VALIDATION_ERROR` with one issue per problem
 */
export async function validate<Output>(
  schema: StandardSchemaV1<unknown, Output>,
  value: unknown,
  where: string,
): Promise<Output> {
  const result = await schema['~standard'].validate(value)
  if (result.issues === undefined) return result.value
  const issues: ErrorIssue[] = result.issues.map((issue) => ({
    path: [where, ...toPath(issue)],
    message: issue.message,
  }))
  throw new AuthwardError('VALIDATION_ERROR', { issues })
}
