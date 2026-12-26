const CODES = new Set(['23505', 'ER_DUP_ENTRY', 'SQLITE_CONSTRAINT_UNIQUE', 'P2002'])
const NUMBERS = new Set([1062, 2067, 2601, 2627, 11000])
const MESSAGES = [/UNIQUE constraint failed/i, /duplicate key/i, /Duplicate entry/i]

function check(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const fields = error as { code?: unknown; errno?: unknown; number?: unknown; message?: unknown }
  if (typeof fields.code === 'string' && CODES.has(fields.code)) return true
  for (const value of [fields.code, fields.errno, fields.number])
    if (typeof value === 'number' && NUMBERS.has(value)) return true
  return (
    typeof fields.message === 'string' &&
    MESSAGES.some((pattern) => pattern.test(fields.message as string))
  )
}

/**
 * True when a database error says a unique column already holds the value. It knows
 * the codes of PostgreSQL, MySQL, SQLite, SQL Server, MongoDB and Prisma, and looks
 * inside `cause` because drivers and ORMs often wrap the original error.
 */
export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error
  for (let depth = 0; depth < 5 && current; depth += 1) {
    if (check(current)) return true
    current = (current as { cause?: unknown }).cause
  }
  return false
}
