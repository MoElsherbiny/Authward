// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { createAuthClient } from '../src'
import type { ClientResult } from '../src/fetch-types'
import { createSessionStore, type SessionState } from '../src/session-store'

interface Who {
  readonly id: string
}
type Answer = ClientResult<Who | null>

const signedIn: Answer = { data: { id: 'ada' }, error: null }
const signedOut: Answer = { data: null, error: null }
const failed = (status: number): Answer => ({
  data: null,
  error: { status, code: 'X', message: 'M' },
})

/** A load whose answers the test releases one by one. */
function manualLoad() {
  const waiting: ((answer: Answer) => void)[] = []
  const load = vi.fn(() => new Promise<Answer>((resolve) => waiting.push(resolve)))
  return { load, answer: (index: number, value: Answer) => waiting[index]?.(value) }
}

describe('a change during a pending load', () => {
  it('starts a new request and drops the older answer', async () => {
    const { load, answer } = manualLoad()
    const store = createSessionStore<Who>({ load, channel: 'race-1' })
    store.subscribe(() => {})

    const changed = store.notifyChange()
    answer(1, signedIn)
    answer(0, signedOut)
    await changed

    expect(load).toHaveBeenCalledTimes(2)
    expect(store.get().data).toEqual({ id: 'ada' })
    store.dispose()
  })

  it('drops the older answer when it arrives first, and lets its caller wait for the new one', async () => {
    const { load, answer } = manualLoad()
    const store = createSessionStore<Who>({ load, channel: 'race-2' })
    const first = store.refetch()
    const changed = store.notifyChange()

    answer(0, signedOut)
    await Promise.resolve()
    const between = store.get()
    answer(1, signedIn)
    await Promise.all([first, changed])

    expect(between.isPending).toBe(true)
    expect(store.get().data).toEqual({ id: 'ada' })
    store.dispose()
  })

  it('shows sign-out at once and ignores the session a late load brings', async () => {
    const { load, answer } = manualLoad()
    const store = createSessionStore<Who>({ load, channel: 'race-3' })
    store.hydrate({ id: 'ada' })
    const first = store.refetch()

    const changed = store.notifyChange({ data: null })
    const atOnce = store.get().data
    answer(0, signedIn)
    answer(1, signedOut)
    await Promise.all([first, changed])

    expect(atOnce).toBeNull()
    expect(store.get().data).toBeNull()
    store.dispose()
  })
})

describe('a failed refetch', () => {
  it.each([0, 429, 503])('keeps the session after status %i', async (status) => {
    const answers = [signedIn, failed(status)]
    const store = createSessionStore<Who>({
      load: async () => answers.shift() ?? signedOut,
      channel: `keep-${status}`,
    })
    await store.refetch()
    await store.refetch()

    expect(store.get()).toMatchObject({ data: { id: 'ada' }, error: { status }, isPending: false })
    store.dispose()
  })

  it.each([
    ['401', failed(401)],
    ['an empty answer', signedOut],
  ])('signs out on %s', async (_name, answer) => {
    const answers = [signedIn, answer]
    const store = createSessionStore<Who>({
      load: async () => answers.shift() ?? signedOut,
      channel: 'out',
    })
    await store.refetch()
    await store.refetch()

    expect(store.get().data).toBeNull()
    store.dispose()
  })

  it('settles with an error when the load throws', async () => {
    const store = createSessionStore<Who>({
      load: () => Promise.reject(new Error('socket hang up')),
      channel: 'throws',
    })
    await store.refetch()

    expect(store.get()).toMatchObject({ isPending: false, error: { code: 'NETWORK_ERROR' } })
    store.dispose()
  })
})

describe('isPending', () => {
  it('is true for the first load only', async () => {
    const store = createSessionStore<Who>({ load: async () => signedIn, channel: 'pending' })
    const seen: SessionState<Who>[] = []
    store.subscribe((state) => seen.push(state))
    await store.refetch()
    const firstLoad = seen.splice(0)
    await store.refetch()
    await store.notifyChange()

    expect(firstLoad.at(0)?.isPending).toBe(true)
    expect(seen.map((state) => state.isPending)).not.toContain(true)
    expect(seen.map((state) => state.isRefetching)).toEqual([true, false, true, false])
    store.dispose()
  })
})

describe('sign-in through the client', () => {
  const user = { id: 'u1', email: 'ada@example.com' }
  const session = { id: 's1', expiresAt: '2026-12-20T10:00:00.000Z' }

  function clientWith(answers: Record<string, unknown>) {
    const calls: string[] = []
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const path = new URL(String(input)).pathname.replace('/api/auth', '')
      calls.push(`${init?.method} ${path}`)
      return Response.json(answers[path] ?? null)
    }
    return { calls, client: createAuthClient({ baseURL: 'https://app.test', fetch }) }
  }
  const call = (client: unknown, ...keys: string[]) =>
    keys.reduce((at, key) => (at as Record<string, unknown>)[key], client) as (
      body?: unknown,
    ) => Promise<{ error: unknown }>

  it('shows the session of the answer before the check returns', async () => {
    const { client } = clientWith({ '/sign-in/email': { user, session } })
    await client.$session.refetch()

    await call(client, 'signIn', 'email')({})

    const state = client.$session.get() as SessionState<{ user: typeof user }>
    expect(state).toMatchObject({ data: { user }, isPending: false, isRefetching: true })
    client.$session.dispose()
  })

  it('waits when sign-up signed somebody in without returning a session', async () => {
    const { client } = clientWith({ '/sign-up/email': { user, signedIn: true } })
    await client.$session.refetch()

    await call(client, 'signUp', 'email')({})

    expect(client.$session.get().isPending).toBe(true)
    client.$session.dispose()
  })

  it('does not go back to pending for a sign-in that needs a second factor', async () => {
    const { client } = clientWith({ '/sign-in/email': { challenge: 'totp', methods: ['totp'] } })
    await client.$session.refetch()

    await call(client, 'signIn', 'email')({})

    expect(client.$session.get().isPending).toBe(false)
    client.$session.dispose()
  })

  it('does not refetch when the browser is being sent to a provider', async () => {
    const { client, calls } = clientWith({
      '/sign-in/social': { url: 'mailto:nobody', redirect: true },
    })

    await call(client, 'signIn', 'social')({ provider: 'github' })

    expect(calls).toEqual(['POST /sign-in/social'])
    client.$session.dispose()
  })
})
