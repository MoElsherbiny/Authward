/** A value Stripe's form encoding can carry. */
export type FormValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly FormValue[]
  | { readonly [key: string]: FormValue }

function append(form: URLSearchParams, key: string, value: FormValue): void {
  if (value === undefined) return
  if (value === null) form.append(key, '')
  else if (Array.isArray(value))
    value.forEach((item: FormValue, index) => {
      append(form, `${key}[${index}]`, item)
    })
  else if (typeof value === 'object')
    for (const [name, item] of Object.entries(value)) append(form, `${key}[${name}]`, item)
  else form.append(key, String(value))
}

/** Encodes nested parameters as Stripe's API reads them: `items[0][price]=price_1`. */
export function toForm(params: Readonly<Record<string, FormValue>>): string {
  const form = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) append(form, key, value)
  return form.toString()
}
