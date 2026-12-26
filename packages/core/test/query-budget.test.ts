import { describe, expect, it } from 'vitest'
import { emailAuth, PASSWORD, request, signUp } from './fixtures/email-auth'

const METHODS = [
  'create',
  'findOne',
  'findMany',
  'update',
  'updateMany',
  'delete',
  'deleteMany',
  'count',
] as const

/** An instance that lists every database call, to catch a change that adds round trips. */
async function counted(storage: 'memory' | 'database') {
  const setup = emailAuth({
    rateLimit: { storage },
    advanced: { ipAddressHeaders: ['x-real-ip'] },
  })
  const calls: string[] = []
  const adapter = setup.adapter as unknown as Record<string, (args: { model: string }) => unknown>
  for (const method of METHODS) {
    const original = adapter[method]
    adapter[method] = (args) => {
      calls.push(`${method} ${args.model}`)
      return original?.(args)
    }
  }
  const { cookie } = await signUp(setup.auth)
  const run = async (req: Request) => {
    calls.length = 0
    req.headers.set('x-real-ip', '203.0.113.9')
    await setup.auth.handler(req)
    return [...calls]
  }
  return { run, cookie }
}

const signIn = () =>
  request('/sign-in/email', { body: { email: 'ada@example.com', password: PASSWORD } })

/** Raise a number here only when the extra round trip is worth it on every request. */
describe('database calls per request', () => {
  it('stays within budget with limits in memory', async () => {
    // Arrange
    const { run, cookie } = await counted('memory')

    // Act
    const read = await run(request('/get-session', { cookie }))
    const signedIn = await run(signIn())

    // Assert
    expect(read).toEqual(['findOne session', 'findOne user'])
    expect(signedIn).toEqual([
      'findOne user',
      'findOne account',
      'findOne account',
      'create session',
    ])
  })

  it('stays within budget with limits in the database', async () => {
    // Arrange
    const { run } = await counted('database')

    // Act
    const signedIn = await run(signIn())

    // Assert: three trips count the try for its network, so one client can't lock an account.
    expect(signedIn.length).toBeLessThanOrEqual(12)
  })
})
