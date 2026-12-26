import { join } from 'node:path'
import { build } from 'esbuild'
import { convertV4MiniflareOptions, Miniflare } from 'miniflare'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CaseResult } from './fixtures/vitest-in-workerd'

// The shared conformance suites, run inside workerd against its real D1, KV and Durable
// Objects. The other test files run them in Node.js against fakes, which is quicker to debug.
const fixtures = join(import.meta.dirname, 'fixtures')
let worker: Miniflare

// What Cloudflare can't do: D1 has no transactions, KV can't count and keeps a key for at least
// a minute, and nobody can move the clock of a Durable Object.
const TRANSACTIONS = [
  'commits work done in a transaction',
  'rolls back every write when the work fails',
  'returns the value of the work',
]
const COUNTER_TTL = 'preserves the original TTL across subsequent increments'
const COUNTERS = [
  'expires a key after its TTL',
  'increments sequentially and atomically under concurrency when supported',
  COUNTER_TTL,
]

beforeAll(async () => {
  const bundle = await build({
    entryPoints: [join(fixtures, 'suites.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    target: 'es2022',
    conditions: ['workerd', 'worker', 'browser'],
    alias: { vitest: join(fixtures, 'vitest-in-workerd.ts') },
  })
  worker = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: bundle.outputFiles[0]?.text ?? '',
      compatibilityDate: '2026-11-01',
      d1Databases: ['STRING_IDS', 'SERIAL_IDS', 'APP'],
      kvNamespaces: ['KV'],
      durableObjects: {
        AUTH_STORE: { className: 'AuthwardStore', useSQLite: true },
        DRIZZLE: { className: 'DrizzleObject', useSQLite: true },
      },
    }),
  )
}, 60_000)

afterAll(() => worker?.dispose())

describe('the shared suites inside workerd', () => {
  it.each([
    { suite: 'd1-string', skipped: TRANSACTIONS },
    { suite: 'd1-serial', skipped: TRANSACTIONS },
    { suite: 'drizzle', skipped: [] },
    { suite: 'kv', skipped: COUNTERS },
    { suite: 'durable-object', skipped: [COUNTER_TTL] },
    { suite: 'integration', skipped: [] },
  ])(
    'passes $suite',
    async ({ suite, skipped }) => {
      const response = await worker.dispatchFetch(`http://localhost/${suite}`)
      const text = await response.text()
      expect(response.status, text).toBe(200)
      const results = JSON.parse(text) as CaseResult[]

      expect(results.filter(({ status }) => status === 'failed')).toEqual([])
      expect(results.filter(({ status }) => status === 'passed').length).toBeGreaterThan(0)
      expect(results.filter(({ status }) => status === 'skipped').map(({ name }) => name)).toEqual(
        skipped,
      )
    },
    60_000,
  )
})
