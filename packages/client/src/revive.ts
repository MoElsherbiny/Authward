const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/

/** JSON reviver that turns ISO timestamps in `...At` and `expires...` fields into dates. */
export function reviveDate(key: string, value: unknown): unknown {
  const dateKey = key.endsWith('At') || key.startsWith('expires')
  return dateKey && typeof value === 'string' && ISO_DATE.test(value) ? new Date(value) : value
}

/** Restores dates in a value that a framework may have sent to the page as JSON. */
export function reviveDates<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value), reviveDate) as T)
}
