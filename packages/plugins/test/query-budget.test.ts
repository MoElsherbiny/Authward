import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { everythingAuth } from './fixtures/everything'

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

beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }))
afterEach(() => vi.useRealTimers())

/** Raise a number here only when the extra round trip is worth it on every request. */
it('keeps the database calls of a busy app within budget with every plugin on', async () => {
  // Arrange
  const app = everythingAuth('as documented')
  const ada = await app.person('Ada')
  const { store } = await app.auth.$context
  const calls: string[] = []
  for (const method of METHODS) {
    const original = store[method].bind(store) as (...args: unknown[]) => unknown
    vi.spyOn(store, method).mockImplementation(((...args: unknown[]) => {
      calls.push(`${method} ${String(args[0])}`)
      return original(...args)
    }) as never)
  }
  const count = async (run: () => Promise<unknown>) => {
    calls.length = 0
    await run()
    return [...calls]
  }

  // Act
  const read = await count(() => ada.browser.call('/get-session'))
  const signedIn = await count(() => app.signInOn(ada.browser, ada.email))

  // Assert
  // Assert: impersonation is looked up on each read, so ending it works straight away.
  expect(read).toEqual([
    'findOne session',
    'findOne user',
    'findOne activeOrganization',
    'findOne impersonation',
  ])
  expect(signedIn.length).toBeLessThanOrEqual(30)
})
