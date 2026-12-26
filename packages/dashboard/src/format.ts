/** A date as `2026-12-22 04:30 UTC`, the same on every server. */
export function formatDate(value: unknown): string {
  const date = toDate(value)
  if (!date) return '—'
  return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

/** How long ago, in rough words: `just now`, `5m ago`, `3h ago`, `2d ago`. */
export function ago(value: unknown, now: Date): string {
  const date = toDate(value)
  if (!date) return '—'
  const seconds = Math.round((now.getTime() - date.getTime()) / 1000)
  if (seconds < 0) return `in ${span(-seconds)}`
  if (seconds < 45) return 'just now'
  return `${span(seconds)} ago`
}

function span(seconds: number): string {
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))}m`
  if (seconds < 86_400) return `${Math.round(seconds / 3600)}h`
  return `${Math.round(seconds / 86_400)}d`
}

/** A `Date` from a `Date`, an ISO string or a number, or `null`. */
export function toDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (typeof value === 'string' || typeof value === 'number') {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? null : date
  }
  return null
}

/** Cuts long text, such as a user agent, to `max` characters with an ellipsis. */
export function clip(value: unknown, max = 60): string {
  if (typeof value !== 'string' || value === '') return '—'
  return value.length > max ? `${value.slice(0, max - 1)}…` : value
}

/** A count with thousands separators, with a noun when given: `12,480` or `1 user`. */
export function count(value: number, noun?: string): string {
  const number = value.toLocaleString('en-US')
  if (!noun) return number
  return `${number} ${value === 1 ? noun : `${noun}s`}`
}

/** The first letter or two of a name, for an avatar. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const letters =
    parts.length > 1 ? `${parts[0]?.[0] ?? ''}${parts.at(-1)?.[0] ?? ''}` : name.trim().slice(0, 2)
  return letters.toUpperCase() || '?'
}
