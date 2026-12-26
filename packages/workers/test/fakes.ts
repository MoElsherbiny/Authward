import { DatabaseSync } from 'node:sqlite'
import type {
  D1DatabaseLike,
  D1StatementLike,
  DurableObjectNamespaceLike,
  DurableObjectStorageLike,
  KVNamespaceLike,
} from '../src/bindings'
import { AuthwardStore } from '../src/store-object'

type Value = string | number | null | bigint | Uint8Array

/** A D1 binding backed by `node:sqlite`. Like D1, it refuses `undefined` and transactions. */
export function fakeD1(): D1DatabaseLike & { readonly sql: string[] } {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  const sql: string[] = []
  const statement = (source: string, values: unknown[]): D1StatementLike => ({
    bind: (...next) => statement(source, next),
    async all<T>() {
      if (/^\s*(begin|commit|rollback)/i.test(source)) throw new Error('D1 refuses BEGIN.')
      if (values.some((value) => value === undefined)) throw new Error('D1_TYPE_ERROR: undefined')
      sql.push(source)
      const prepared = db.prepare(source)
      const params = values as Value[]
      if (prepared.columns().length > 0) {
        const results = prepared.all(...params) as T[]
        return {
          results,
          meta: { changes: /^\s*(insert|update|delete)/i.test(source) ? results.length : 0 },
        }
      }
      const run = prepared.run(...params)
      return {
        results: [],
        meta: { changes: Number(run.changes), last_row_id: Number(run.lastInsertRowid) },
      }
    },
  })
  return { sql, prepare: (source) => statement(source, []) }
}

/** A KV namespace in memory, with expiries read from `clock`. */
export function fakeKV(clock = { now: () => Date.now() }) {
  const entries = new Map<string, { value: string; expiresAt: number | null }>()
  const puts: { key: string; ttl: number | undefined }[] = []
  const kv: KVNamespaceLike = {
    async get(key) {
      const entry = entries.get(key)
      if (!entry || (entry.expiresAt !== null && entry.expiresAt <= clock.now())) return null
      return entry.value
    },
    async put(key, value, options) {
      const ttl = options?.expirationTtl
      if (ttl !== undefined && ttl < 60) throw new Error('KV: expirationTtl must be at least 60.')
      puts.push({ key, ttl })
      entries.set(key, { value, expiresAt: ttl === undefined ? null : clock.now() + ttl * 1000 })
    },
    async delete(key) {
      entries.delete(key)
    },
  }
  return { kv, entries, puts }
}

/** Durable Object storage over `node:sqlite`. `plans` holds how SQLite ran each query. */
export function fakeObjectStorage() {
  const db = new DatabaseSync(':memory:')
  const alarm = { at: null as number | null }
  const plans: string[] = []
  const storage: DurableObjectStorageLike = {
    sql: {
      exec(query, ...bindings) {
        const values = bindings as Value[]
        if (!query.startsWith('create'))
          for (const row of db.prepare(`explain query plan ${query}`).all(...values))
            plans.push(String(row.detail))
        const rows = db.prepare(query).all(...values) as Record<string, unknown>[]
        return { toArray: () => rows }
      },
    },
    getAlarm: async () => alarm.at,
    async setAlarm(time) {
      alarm.at = time
    },
  }
  const keys = () =>
    db
      .prepare('select key from entries order by key')
      .all()
      .map((row) => row.key)
  return { storage, keys, alarm, plans }
}

/** A Durable Object namespace that makes one {@link AuthwardStore} per name. */
export function fakeStoreNamespace() {
  const objects = new Map<
    string,
    { store: AuthwardStore; storage: ReturnType<typeof fakeObjectStorage> }
  >()
  const namespace: DurableObjectNamespaceLike = {
    idFromName: (name) => name,
    get(id: never) {
      const name = String(id)
      let found = objects.get(name)
      if (!found) {
        const storage = fakeObjectStorage()
        found = { store: new AuthwardStore({ storage: storage.storage }), storage }
        objects.set(name, found)
      }
      const { store } = found
      return { fetch: (input, init) => store.fetch(new Request(input, init)) }
    },
  }
  return { namespace, objects }
}
