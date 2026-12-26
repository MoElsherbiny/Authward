import { createAuth, toTables } from '@authward/core'
import { drizzleAdapter } from '@authward/drizzle'
import { generateSchemaSQL, getMigrations } from '@authward/kysely'
import { drizzle } from 'drizzle-orm/durable-sqlite'
import { Kysely } from 'kysely'
import {
  AuthwardStore,
  CLOUDFLARE_IP_HEADERS,
  type D1DatabaseLike,
  D1Dialect,
  type DurableObjectNamespaceLike,
  type DurableObjectStateLike,
  d1Adapter,
  durableObjectRateLimit,
  durableObjectStorage,
  type KVNamespaceLike,
  kvStorage,
  workersAuth,
} from '../../src/index'

export { AuthwardStore }

interface Env {
  readonly DB: D1DatabaseLike
  readonly KV: KVNamespaceLike
  readonly AUTH_STORE: DurableObjectNamespaceLike
  readonly DRIZZLE: DurableObjectNamespaceLike
  readonly AUTH_SECRET: string
}

const authWith = (kind: 'durable-object' | 'kv') =>
  workersAuth((env: Env) =>
    createAuth({
      secret: env.AUTH_SECRET,
      baseURL: 'http://localhost',
      basePath: `/${kind}/api/auth`,
      database: d1Adapter(env.DB),
      secondaryStorage:
        kind === 'kv' ? kvStorage(env.KV) : durableObjectStorage(env.AUTH_STORE, { shards: 1 }),
      rateLimit: { enabled: true, store: durableObjectRateLimit(env.AUTH_STORE, { shards: 1 }) },
      emailAndPassword: { enabled: true },
      advanced: { ipAddressHeaders: CLOUDFLARE_IP_HEADERS },
    }),
  )
const durable = authWith('durable-object')
const kv = authWith('kv')

async function migrate(env: Env): Promise<Response> {
  const db = new Kysely<Record<string, never>>({ dialect: new D1Dialect(env.DB) })
  const plan = await getMigrations(db, { type: 'sqlite', tables: toTables(durable(env).schema) })
  const statements = plan.compile()
  await plan.run()
  return Response.json(statements)
}

async function useStore(env: Env): Promise<Response> {
  const storage = durableObjectStorage(env.AUTH_STORE, { name: 'direct' })
  const counts = await Promise.all(Array.from({ length: 5 }, () => storage.increment?.('n', 60)))
  await storage.set('kept', 'kept', 600)
  await storage.set('gone', 'gone', 0.001)
  await new Promise((resolve) => setTimeout(resolve, 5))
  const [read, gone] = [await storage.get('kept'), await storage.get('gone')]
  return Response.json({ counts: counts.sort(), read, gone })
}

/** A Durable Object that keeps its users in its own database, through Drizzle. */
export class DrizzleObject {
  constructor(private readonly state: DurableObjectStateLike) {}

  async fetch(): Promise<Response> {
    const adapter = drizzleAdapter(drizzle(this.state.storage as never), { provider: 'sqlite' })
    const auth = createAuth({
      secret: crypto.randomUUID() + crypto.randomUUID(),
      database: adapter,
    })
    const tables = toTables(auth.schema)
    for (const statement of generateSchemaSQL({ type: 'sqlite', tables }))
      this.state.storage.sql.exec(statement)
    const { store } = await auth.$context
    const add = (into: typeof store, email: string) =>
      into.create('user', { name: 'Ada', email, emailVerified: true })
    await store.transaction((tx) => add(tx, 'kept@example.com'))
    const error = await store
      .transaction(async (tx) => {
        await add(tx, 'undone@example.com')
        throw new Error('stop')
      })
      .catch((reason: Error) => reason.message)
    return Response.json({ error, users: await store.count('user') })
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (pathname === '/migrate') return migrate(env)
    if (pathname === '/store') return useStore(env)
    if (pathname === '/drizzle')
      return env.DRIZZLE.get(env.DRIZZLE.idFromName('one') as never).fetch('https://object/')
    return (pathname.startsWith('/kv/') ? kv : durable)(env).handler(request)
  },
}
