import { describe, expect, it } from 'vitest'
import { emailAuth, PASSWORD, request } from '../test/fixtures/email-auth'

// Budgets for the median, in milliseconds, set well above a CI machine's usual time so only
// a real slowdown fails. The test hasher (scrypt logN 10) keeps sign-in short; real apps hash
// about 16 times slower, so this measures Authward's own work around the hash.
// Core is runtime-neutral, so its tests have no Node types. Vitest runs on Node, where this exists.
declare const process: { stdout: { write(line: string): boolean } }

const BUDGET_MS = { getSession: 5, getSessionAnonymous: 2, signIn: 60 }
const RUNS = 200
const WARMUP = 20

async function median(run: () => Promise<unknown>, runs = RUNS): Promise<number> {
  for (let i = 0; i < WARMUP; i++) await run()
  const times: number[] = []
  for (let i = 0; i < runs; i++) {
    const start = performance.now()
    await run()
    times.push(performance.now() - start)
  }
  times.sort((a, b) => a - b)
  return times[Math.floor(times.length / 2)] ?? Number.NaN
}

async function setup() {
  const { auth } = emailAuth({ rateLimit: { enabled: false } })
  const email = 'bench@example.com'
  const created = await auth.handler(
    request('/sign-up/email', { body: { email, password: PASSWORD, name: 'Bench' } }),
  )
  const cookie = created.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')
  return { auth, email, cookie }
}

describe('auth latency budgets', () => {
  it('keeps session reads and sign-in within budget', async () => {
    // Arrange
    const { auth, email, cookie } = await setup()

    // Act
    const results = {
      getSession: await median(() => auth.handler(request('/get-session', { cookie }))),
      getSessionAnonymous: await median(() => auth.handler(request('/get-session'))),
      signIn: await median(
        () => auth.handler(request('/sign-in/email', { body: { email, password: PASSWORD } })),
        50,
      ),
    }
    // One JSON line that CI keeps as an artifact, so slowdowns can be tracked over time.
    process.stdout.write(`latency ${JSON.stringify({ budgetMs: BUDGET_MS, medianMs: results })}\n`)

    // Assert
    expect(results.getSession).toBeLessThan(BUDGET_MS.getSession)
    expect(results.getSessionAnonymous).toBeLessThan(BUDGET_MS.getSessionAnonymous)
    expect(results.signIn).toBeLessThan(BUDGET_MS.signIn)
  })
})
