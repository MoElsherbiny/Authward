import { join } from 'node:path'
import { build } from 'esbuild'
import { convertV4MiniflareOptions, Miniflare } from 'miniflare'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// These run in workerd, the runtime behind Cloudflare Workers, which refuses things a fake
// allows: using one request's connection in another, or BEGIN in D1.
const BASE = 'http://localhost'
let worker: Miniflare

async function call(path: string, body?: unknown, cookie = '') {
  const response = await worker.dispatchFetch(`${BASE}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { origin: BASE, 'content-type': 'application/json', cookie },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const cookies = response.headers
    .getSetCookie()
    .map((item) => item.split(';')[0])
    .join('; ')
  return { status: response.status, data: (await response.json()) as unknown, cookies }
}

beforeAll(async () => {
  const bundle = await build({
    entryPoints: [join(import.meta.dirname, 'fixtures', 'worker.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    target: 'es2022',
    conditions: ['workerd', 'worker', 'browser'],
  })
  worker = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: bundle.outputFiles[0]?.text ?? '',
      compatibilityDate: '2026-11-01',
      d1Databases: ['DB'],
      kvNamespaces: ['KV'],
      durableObjects: {
        AUTH_STORE: { className: 'AuthwardStore', useSQLite: true },
        DRIZZLE: { className: 'DrizzleObject', useSQLite: true },
      },
      bindings: { AUTH_SECRET: 'kq3Vb8Lr2Xz9Pw4Nt7Hc1Jm6Yd5Fs0GaQ' },
    }),
  )
  await call('/migrate', {})
}, 60_000)

afterAll(() => worker?.dispose())

describe('a Worker in workerd', () => {
  it('migrates D1 once, then finds nothing to do', async () => {
    expect((await call('/migrate', {})).data).toEqual([])
  })

  it.each(['durable-object', 'kv'])(
    'serves many requests in one isolate with %s sessions',
    async (kind) => {
      // Arrange
      const email = `${kind}@example.com`
      const user = { name: 'Ada', email, password: 'a long enough passphrase' }
      const path = (name: string) => `/${kind}/api/auth/${name}`

      // Act
      const signUp = await call(path('sign-up/email'), user)
      const reads = []
      for (let index = 0; index < 5; index++)
        reads.push(await call(path('get-session'), undefined, signUp.cookies))
      const parallel = await Promise.all(
        Array.from({ length: 5 }, () => call(path('get-session'), undefined, signUp.cookies)),
      )
      const again = await call(path('sign-up/email'), user)

      // Assert
      expect(signUp.status).toBe(200)
      for (const { data } of [...reads, ...parallel])
        expect(data).toMatchObject({ user: { email } })
      expect(again.status).toBeGreaterThanOrEqual(400)
    },
  )

  it('counts and expires in the Durable Object, and its sweep removes only what is due', async () => {
    const { data } = await call('/store', {})

    expect(data).toEqual({ counts: [1, 2, 3, 4, 5], read: 'kept', gone: null })
  })

  it('rolls back a Drizzle transaction inside a Durable Object', async () => {
    const { data } = await call('/drizzle', {})

    expect(data).toEqual({ error: 'stop', users: 1 })
  })
})
