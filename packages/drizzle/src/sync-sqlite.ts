import type { AdapterDriver } from '@authward/core'
import { type SQL, sql } from 'drizzle-orm'

/** Runs one piece of work at a time. */
type Lock = <T>(work: () => Promise<T>) => Promise<T>

/** The parts of a synchronous Drizzle SQLite database this file uses. */
export interface SyncSqlite {
  readonly resultKind?: 'sync' | 'async'
  readonly $client?: object
  run?(query: SQL): unknown
}

/** The storage of a Cloudflare Durable Object, which refuses BEGIN and has its own way. */
interface DurableObjectStorage {
  transactionSync: unknown
  transaction<R>(run: () => Promise<R>): Promise<R>
}

const isDurableObject = (client: object | undefined): client is DurableObjectStorage =>
  typeof (client as Partial<DurableObjectStorage> | undefined)?.transactionSync === 'function'

const locks = new WeakMap<object, Lock>()

/** One lock per connection, shared by every adapter that uses it. */
function lockOf(connection: object): Lock {
  const known = locks.get(connection)
  if (known) return known
  let last: Promise<unknown> = Promise.resolve()
  const lock: Lock = (work) => {
    const result = last.then(work)
    last = result.catch(() => undefined)
    return result
  }
  locks.set(connection, lock)
  return lock
}

/** Whether a Drizzle database answers at once: better-sqlite3, `bun:sqlite`, Expo and others. */
export const isSyncSqlite = (db: SyncSqlite): boolean => db.resultKind === 'sync'

async function explicitTransaction<R>(db: SyncSqlite, work: () => Promise<R>): Promise<R> {
  // Taking the write lock first means two processes wait for each other instead of failing.
  db.run?.(sql`begin immediate`)
  try {
    const result = await work()
    db.run?.(sql`commit`)
    return result
  } catch (error) {
    try {
      db.run?.(sql`rollback`)
    } catch {
      // SQLite has already rolled back after some errors. The first error is the useful one.
    }
    throw error
  }
}

/**
 * Adds transactions to a driver over a synchronous SQLite connection. Drizzle's own
 * `transaction` commits, or throws, before asynchronous work is done, so this opens and closes
 * the transaction itself. There is one connection, so every other query waits for its end:
 * otherwise it would join the transaction and be rolled back with it.
 */
export function withSyncTransactions(db: SyncSqlite, driver: AdapterDriver): AdapterDriver {
  const client = db.$client
  const lock = lockOf(client ?? db)
  const { increment, close } = driver
  return {
    create: (args) => lock(() => driver.create(args)),
    findOne: (args) => lock(() => driver.findOne(args)),
    findMany: (args) => lock(() => driver.findMany(args)),
    update: (args) => lock(() => driver.update(args)),
    updateMany: (args) => lock(() => driver.updateMany(args)),
    delete: (args) => lock(() => driver.delete(args)),
    deleteMany: (args) => lock(() => driver.deleteMany(args)),
    count: (args) => lock(() => driver.count(args)),
    ...(increment ? { increment: (args) => lock(() => increment(args)) } : {}),
    ...(close ? { close: () => lock(() => close()) } : {}),
    transaction: (run) =>
      lock(() =>
        isDurableObject(client)
          ? client.transaction(() => run(driver))
          : explicitTransaction(db, () => run(driver)),
      ),
  }
}
