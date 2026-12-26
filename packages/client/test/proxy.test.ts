import { describe, expect, it, vi } from 'vitest'
import type { ClientResult } from '../src/fetch-types'
import type { FetchRequest } from '../src/fetcher'
import { createProxy, toPath } from '../src/proxy'

type Call = (input?: unknown, options?: object) => Promise<ClientResult<unknown>>
interface Dynamic {
  readonly listSessions: Call
  readonly getSession: Call
  readonly signOut: Call
  readonly ok: Call
  readonly item: { readonly replace: Call; readonly patch: Call; readonly remove: Call }
  readonly signIn: { readonly email: Call }
  readonly twoFactor: { readonly enable: Call; readonly verify: Call }
  readonly then: unknown
}

function setup(result: ClientResult<unknown> = { data: {}, error: null }) {
  const requests: FetchRequest[] = []
  const fetcher = async <T>(request: FetchRequest) => {
    requests.push(request)
    return result as ClientResult<T>
  }
  const onSessionChange = vi.fn()
  const client = createProxy({
    fetcher,
    onSessionChange,
    pathMethods: {
      '/two-factor/enable': 'POST',
      '/item/replace': 'PUT',
      '/item/patch': 'PATCH',
      '/item/remove': 'DELETE',
    },
    sessionRoutes: ['/two-factor/verify'],
  })
  return { client: client as Dynamic, requests, onSessionChange }
}

describe('createProxy', () => {
  it('turns property chains into kebab-case paths', () => {
    // Arrange
    const keys = ['signIn', 'socialProvider']

    // Act
    const path = toPath(keys)

    // Assert
    expect(path).toBe('/sign-in/social-provider')
  })

  it('picks GET for queries and POST for bodies and known routes', async () => {
    // Arrange
    const { client, requests } = setup()

    // Act
    await client.listSessions()
    await client.getSession({ query: { disableRefresh: true } })
    await client.signIn.email({ email: 'a@b.c' })
    await client.signOut()
    await client.twoFactor.enable()
    await client.ok(undefined, { method: 'POST' })

    // Assert
    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /list-sessions',
      'GET /get-session',
      'POST /sign-in/email',
      'POST /sign-out',
      'POST /two-factor/enable',
      'POST /ok',
    ])
    expect(requests[1]?.query).toEqual({ disableRefresh: true })
  })

  it('reports session changes only for successful session routes', async () => {
    // Arrange
    const ok = setup()
    const failed = setup({ data: null, error: { status: 401, code: 'X', message: 'M' } })

    // Act
    await ok.client.listSessions()
    await ok.client.signIn.email({})
    await failed.client.signIn.email({})

    // Assert
    expect(ok.onSessionChange).toHaveBeenCalledTimes(1)
    expect(failed.onSessionChange).not.toHaveBeenCalled()
  })

  it('is not mistaken for a promise and ignores symbols', () => {
    // Arrange
    const { client } = setup()

    // Act
    const values = [client.then, Reflect.get(client, Symbol.iterator)]

    // Assert
    expect(values).toEqual([undefined, undefined])
  })

  it('refetches the session after a plugin session route', async () => {
    // Arrange
    const { client, onSessionChange } = setup()

    // Act
    await client.twoFactor.enable()
    await client.twoFactor.verify({ code: '123456' })

    // Assert
    expect(onSessionChange).toHaveBeenCalledTimes(1)
  })

  it('forwards PUT, PATCH and DELETE methods with their bodies', async () => {
    // Arrange
    const { client, requests } = setup()

    // Act
    await client.item.replace({ name: 'a' })
    await client.item.patch({ name: 'b' })
    await client.item.remove({ id: '1' })
    await client.ok({ id: '2' }, { method: 'DELETE' })

    // Assert
    expect(requests.map((r) => [r.method, r.path, r.body])).toEqual([
      ['PUT', '/item/replace', { name: 'a' }],
      ['PATCH', '/item/patch', { name: 'b' }],
      ['DELETE', '/item/remove', { id: '1' }],
      ['DELETE', '/ok', { id: '2' }],
    ])
  })

  it('asks again with POST when the guessed GET is not allowed', async () => {
    const methods: string[] = []
    const client = createProxy({
      fetcher: async <T>(request: FetchRequest) => {
        methods.push(request.method)
        if (request.method === 'POST') return { data: {}, error: null } as ClientResult<T>
        return { data: null, error: { status: 405, code: 'METHOD_NOT_ALLOWED', message: '' } }
      },
      onSessionChange: () => {},
    }) as Dynamic

    const guessed = await client.ok()
    await client.ok(undefined, { method: 'GET' })

    expect(guessed.error).toBeNull()
    expect(methods).toEqual(['GET', 'POST', 'GET'])
  })
})
