/** Formats a date in the screen's language, or nothing when it's missing. */
export function formatDate(locale: string, date: Date | null): string {
  if (!date || Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

/** A role's display name, falling back to the role itself for custom roles. */
export function roleLabel(t: (key: string) => string, role: string): string {
  const key = `roles.${role}`
  const label = t(key)
  return label === key ? role : label
}

/** One choice of a `Select`. */
export interface SelectOption {
  readonly value: string
  readonly label: string
}
