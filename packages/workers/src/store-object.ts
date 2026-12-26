import type { DurableObjectStateLike, DurableObjectStorageLike } from './bindings'
import { parseStoreRequest, type StoreRequest } from './store-protocol'

interface Entry {
  readonly value: string
  /** Milliseconds since the epoch, or `null` for no expiry. */
  readonly expiresAt: number | null
}

interface Counter {
  readonly count: number
  readonly resetAt: number
}

/** Expired entries already read as gone, so removing them can wait and be done together. */
const SWEEP_GAP = 60_000
/** How many entries one sweep removes, so it never holds up requests for long. */
const SWEEP_SIZE = 5000

const TABLES = [
  'create table if not exists entries (key text primary key, value text not null, expiresAt integer) without rowid',
  'create index if not exists entries_expiry on entries (expiresAt) where expiresAt is not null',
]

/**
 * A Durable Object that keeps Authward's secondary storage and rate-limit counters in its
 * SQLite database, so bind its class under `new_sqlite_classes`. A counter is read and written
 * without waiting in between, so two requests at the same moment can't both pass a limit. An
 * alarm removes expired keys at most once a minute, and reads only those. Export it from your
 * Worker and bind it in `wrangler.jsonc`; only your own Worker can reach it.
 * @example
 * export { AuthwardStore } from '@authward/workers'
 */
export class AuthwardStore {
  private readonly storage: DurableObjectStorageLike

  constructor(state: DurableObjectStateLike, _env?: unknown) {
    this.storage = state.storage
    for (const statement of TABLES) this.storage.sql.exec(statement)
  }

  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST') return new Response(null, { status: 405 })
    const call = parseStoreRequest(await request.json().catch(() => null))
    if (!call) return Response.json({ error: 'bad_request' }, { status: 400 })
    const { answer, expiresAt } = this.run(call)
    if (expiresAt !== null) await this.wakeFor(expiresAt)
    return Response.json(answer)
  }

  /** Does one call without waiting, so no other call can come in between. */
  private run(call: StoreRequest): { answer: unknown; expiresAt: number | null } {
    const key = `${call.op === 'hit' ? 'hit' : 'kv'}:${call.key}`
    const read = (answer: unknown) => ({ answer, expiresAt: null })
    if (call.op === 'delete') {
      const { length } = this.query('delete from entries where key = ? returning key', key)
      return read({ deleted: length > 0 })
    }
    if (call.op === 'get') return read({ value: this.live(key, Date.now())?.value ?? null })
    if (call.op === 'set') {
      const expiresAt = call.ttl === undefined ? null : Date.now() + Math.ceil(call.ttl * 1000)
      return { answer: { ok: true }, expiresAt: this.write(key, call.value, expiresAt) }
    }
    if (call.op === 'increment') return this.increment(key, call.ttl)
    const entry = this.live(key, call.now)
    const old = entry ? (JSON.parse(entry.value) as Counter) : undefined
    const counter: Counter =
      old && old.resetAt > call.now
        ? { count: old.count + 1, resetAt: old.resetAt }
        : { count: 1, resetAt: call.now + call.rule.window * 1000 }
    this.write(key, JSON.stringify(counter), counter.resetAt)
    return { answer: counter, expiresAt: counter.resetAt }
  }

  /** Adds 1 to a counter kept as a plain value; a new counter expires after `ttl` seconds. */
  private increment(key: string, ttl: number): { answer: unknown; expiresAt: number | null } {
    const now = Date.now()
    const old = this.live(key, now)
    const count = (Number(old?.value) || 0) + 1
    const expiresAt = old ? old.expiresAt : now + Math.ceil(ttl * 1000)
    return { answer: { count }, expiresAt: this.write(key, String(count), expiresAt) }
  }

  private query<T>(sql: string, ...values: unknown[]): T[] {
    return this.storage.sql.exec(sql, ...values).toArray() as T[]
  }

  private live(key: string, now: number): Entry | undefined {
    const [entry] = this.query<Entry>('select value, expiresAt from entries where key = ?', key)
    return entry && (entry.expiresAt === null || entry.expiresAt > now) ? entry : undefined
  }

  private write(key: string, value: string, expiresAt: number | null): number | null {
    this.query(
      `insert into entries (key, value, expiresAt) values (?, ?, ?)
       on conflict (key) do update set value = excluded.value, expiresAt = excluded.expiresAt`,
      key,
      value,
      expiresAt,
    )
    return expiresAt
  }

  private async wakeFor(expiresAt: number): Promise<void> {
    const at = Math.max(expiresAt, Date.now() + SWEEP_GAP)
    const alarm = await this.storage.getAlarm()
    if (alarm === null || at < alarm) await this.storage.setAlarm(at)
  }

  /** Removes expired keys, then wakes again when the next one expires. */
  async alarm(): Promise<void> {
    const now = Date.now()
    this.query(
      `delete from entries where key in (
         select key from entries where expiresAt <= ? order by expiresAt limit ${SWEEP_SIZE})`,
      now,
    )
    const [next] = this.query<{ at: number }>(
      'select expiresAt as at from entries where expiresAt is not null order by expiresAt limit 1',
    )
    if (!next) return
    // Still overdue means one sweep was not enough, so go on soon, after waiting requests.
    await this.storage.setAlarm(next.at <= now ? now + 1000 : Math.max(next.at, now + SWEEP_GAP))
  }
}
