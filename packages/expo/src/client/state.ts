import type { TokenStore } from './storage'

/** Entries that live at least this long, in seconds, are worth keeping across restarts. */
const KEEP_FROM = 1800

interface Entry {
  readonly value: string
  /** When it ends, in ms, or `null` for as long as the app runs. */
  readonly expiresAt: number | null
}

/** The flow state an app holds instead of cookies, plus its own notes. */
export interface ClientState {
  /** The request header with the server's flow state, or `null` when there is none. */
  header(): Promise<string | null>
  /** Takes the `set-auth-state` header of an answer. */
  absorb(header: string | null): Promise<void>
  /** Reads a note of the app's own, such as a PKCE verifier. */
  read(name: string): Promise<string | null>
  /** Writes a note for `seconds`, or removes it with `null`. */
  write(name: string, value: string | null, seconds?: number): Promise<void>
}

/** Notes are kept apart from the server's state, and never sent. */
const NOTE = 'note:'

function parse(json: string | null): [string, Entry][] {
  try {
    const rows = JSON.parse(json ?? '[]') as unknown
    return Array.isArray(rows) ? (rows as [string, Entry][]) : []
  } catch {
    return []
  }
}

/**
 * Keeps the short-lived state a browser would keep in cookies: a sign-in waiting for its
 * second step, a passkey challenge, a trusted device. Entries that outlive a restart go to
 * the token store when it can hold them. A store that fails only costs that convenience.
 */
export function createClientState(store: TokenStore, now: () => number = Date.now): ClientState {
  const entries = new Map<string, Entry>()
  let loading: Promise<void> | undefined
  const load = (): Promise<void> => {
    loading ??= (async () => {
      const saved = await store.getState?.().catch(() => null)
      for (const [name, entry] of parse(saved ?? null)) entries.set(name, entry)
    })()
    return loading
  }
  const live = (): [string, Entry][] =>
    [...entries].filter(([, entry]) => entry.expiresAt === null || entry.expiresAt > now())
  const save = async (): Promise<void> => {
    const kept = live().filter(([, entry]) => (entry.expiresAt ?? 0) - now() >= KEEP_FROM * 1000)
    await store.setState?.(kept.length > 0 ? JSON.stringify(kept) : null).catch(() => undefined)
  }
  const put = (name: string, value: string, seconds: number | null): void => {
    if (value === '' || (seconds !== null && seconds <= 0)) entries.delete(name)
    else entries.set(name, { value, expiresAt: seconds === null ? null : now() + seconds * 1000 })
  }
  return {
    async header() {
      await load()
      const pairs = live().filter(([name]) => !name.startsWith(NOTE))
      return pairs.map(([name, entry]) => `${name}=${entry.value}`).join('; ') || null
    },
    async absorb(header) {
      if (!header) return
      await load()
      for (const row of parse(header) as unknown as [string, string, number | null][])
        if (typeof row[0] === 'string' && typeof row[1] === 'string') put(row[0], row[1], row[2])
      await save()
    },
    async read(name) {
      await load()
      return live().find(([key]) => key === NOTE + name)?.[1].value ?? null
    },
    async write(name, value, seconds = 0) {
      await load()
      put(NOTE + name, value ?? '', seconds)
      await save()
    },
  }
}
