import { createAuth, createScryptHasher, toTables } from '@authward/core'
import { drizzleAdapter } from '@authward/drizzle'
import { generateSchemaSQL, getMigrations } from '@authward/kysely'
import {
  runAdapterSuite,
  runIntegrationSuite,
  runSecondaryStorageSuite,
  suitePlugin,
  suiteTables,
} from '@authward/test-utils'
import { drizzle } from 'drizzle-orm/durable-sqlite'
import {
  AuthwardStore,
  CLOUDFLARE_IP_HEADERS,
  type D1DatabaseLike,
  type DurableObjectNamespaceLike,
  type DurableObjectStateLike,
  d1Adapter,
  durableObjectRateLimit,
  durableObjectStorage,
  type KVNamespaceLike,
  kvStorage,
  workersAuth,
} from '../../src/index'
import { type CaseResult, runSuite } from './vitest-in-workerd'

export { AuthwardStore }

interface Env {
  readonly STRING_IDS: D1DatabaseLike
  readonly SERIAL_IDS: D1DatabaseLike
  readonly APP: D1DatabaseLike
  readonly KV: KVNamespaceLike
  readonly AUTH_STORE: DurableObjectNamespaceLike
  readonly DRIZZLE: DurableObjectNamespaceLike
}

const BASE = 'https://app.test'

const d1Suite = (database: D1DatabaseLike, ids: 'string' | 'serial') => () =>
  runAdapterSuite({
    name: 'd1',
    ids,
    transactions: false,
    make: async ({ tables }) => {
      const adapter = d1Adapter(database)
      await (await getMigrations(adapter.kysely, { type: 'sqlite', tables, ids })).run()
      return adapter
    },
  })

const getAuth = workersAuth((env: Env) =>
  createAuth({
    secret: 'q7Zr2mVx9LpK4tWc8NbH3sYd6FjG1uEa5RoTiXwM0',
    baseURL: BASE,
    database: d1Adapter(env.APP),
    secondaryStorage: durableObjectStorage(env.AUTH_STORE, { name: 'app' }),
    rateLimit: { store: durableObjectRateLimit(env.AUTH_STORE) },
    advanced: { ipAddressHeaders: CLOUDFLARE_IP_HEADERS },
    emailAndPassword: { enabled: true, password: createScryptHasher({ logN: 10 }) },
    plugins: [suitePlugin()],
  }),
)

let visitors = 0
const integrationSuite = (env: Env) => () =>
  runIntegrationSuite({
    name: 'workers',
    baseURL: BASE,
    make: async () => {
      const auth = getAuth(env)
      const tables = toTables(auth.schema)
      const { kysely } = d1Adapter(env.APP)
      await (await getMigrations(kysely, { type: 'sqlite', tables, ids: 'string' })).run()
      // Each case is its own visitor, since the limits live on between them here.
      visitors += 1
      const ip = `198.51.100.${visitors}`
      return {
        fetch: (request) => {
          const headers = new Headers(request.headers)
          headers.set('cf-connecting-ip', ip)
          return auth.handler(new Request(request, { headers }))
        },
      }
    },
  })

const SUITES: Record<string, (env: Env) => () => void> = {
  'd1-string': (env) => d1Suite(env.STRING_IDS, 'string'),
  'd1-serial': (env) => d1Suite(env.SERIAL_IDS, 'serial'),
  integration: integrationSuite,
  kv: (env) => () => {
    let namespace = 0
    runSecondaryStorageSuite({
      name: 'kv',
      minTtl: 60,
      make: () => {
        namespace += 1
        return kvStorage(env.KV, { prefix: `${namespace}:` })
      },
    })
  },
  'durable-object': (env) => () => {
    let store = 0
    runSecondaryStorageSuite({
      name: 'durable-object',
      make: () => {
        store += 1
        return durableObjectStorage(env.AUTH_STORE, { name: `suite-${store}` })
      },
    })
  },
}

/** Runs the adapter suite on a Durable Object's own database, which can roll back. */
export class DrizzleObject {
  constructor(private readonly state: DurableObjectStateLike) {}

  async fetch(): Promise<Response> {
    const { storage } = this.state
    for (const statement of generateSchemaSQL({ type: 'sqlite', tables: suiteTables }))
      storage.sql.exec(statement)
    const adapter = drizzleAdapter(drizzle(storage as never), { provider: 'sqlite' })
    const results = await runSuite(() => runAdapterSuite({ name: 'drizzle', make: () => adapter }))
    return Response.json(results)
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const name = new URL(request.url).pathname.slice(1)
    if (name === 'drizzle')
      return env.DRIZZLE.get(env.DRIZZLE.idFromName('one') as never).fetch('https://object/')
    const suite = SUITES[name]
    if (!suite) return new Response('Not found', { status: 404 })
    const results: CaseResult[] = await runSuite(suite(env))
    return Response.json(results)
  },
}
