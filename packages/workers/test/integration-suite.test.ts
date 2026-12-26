import { createAuth, createScryptHasher, toTables } from '@authward/core'
import { getMigrations } from '@authward/kysely'
import { runIntegrationSuite, suitePlugin } from '@authward/test-utils'
import { CLOUDFLARE_IP_HEADERS, workersAuth } from '../src/auth-for'
import { d1Adapter } from '../src/d1-adapter'
import { durableObjectRateLimit, durableObjectStorage } from '../src/store-client'
import { fakeD1, fakeStoreNamespace } from './fakes'

const BASE = 'https://app.test'

interface Env {
  readonly DB: ReturnType<typeof fakeD1>
  readonly AUTH_STORE: ReturnType<typeof fakeStoreNamespace>['namespace']
}

const getAuth = workersAuth((env: Env) =>
  createAuth({
    secret: 'q7Zr2mVx9LpK4tWc8NbH3sYd6FjG1uEa5RoTiXwM0',
    baseURL: BASE,
    database: d1Adapter(env.DB),
    secondaryStorage: durableObjectStorage(env.AUTH_STORE),
    rateLimit: { store: durableObjectRateLimit(env.AUTH_STORE) },
    advanced: { ipAddressHeaders: CLOUDFLARE_IP_HEADERS },
    emailAndPassword: { enabled: true, password: createScryptHasher({ logN: 10 }) },
    plugins: [suitePlugin()],
  }),
)

runIntegrationSuite({
  name: 'workers (D1 and Durable Objects)',
  baseURL: BASE,
  make: async () => {
    const env: Env = { DB: fakeD1(), AUTH_STORE: fakeStoreNamespace().namespace }
    const auth = getAuth(env)
    const adapter = auth.options.database as ReturnType<typeof d1Adapter>
    const tables = toTables(auth.schema)
    await (await getMigrations(adapter.kysely, { type: 'sqlite', tables, ids: 'string' })).run()
    return {
      fetch: (request) => {
        const headers = new Headers(request.headers)
        headers.set('cf-connecting-ip', '198.51.100.7')
        return auth.handler(new Request(request, { headers }))
      },
    }
  },
})
