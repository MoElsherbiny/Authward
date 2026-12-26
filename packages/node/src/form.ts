function append(params: URLSearchParams, key: string, value: unknown): void {
  if (value === undefined || value === null) return
  if (Array.isArray(value)) for (const item of value) append(params, key, item)
  else if (typeof value === 'object')
    // The bracket form is what `express.urlencoded({ extended: true })` parsed it from.
    for (const [name, item] of Object.entries(value)) append(params, `${key}[${name}]`, item)
  else params.append(key, String(value))
}

/** Writes a parsed form back as `application/x-www-form-urlencoded`, repeating array values. */
export function encodeForm(form: unknown): string {
  const params = new URLSearchParams()
  if (typeof form === 'object' && form !== null)
    for (const [key, value] of Object.entries(form)) append(params, key, value)
  return params.toString()
}
