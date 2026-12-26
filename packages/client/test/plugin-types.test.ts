import { type AuthPlugin, createAuth, createEndpoint } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { z } from 'zod'
import { createAuthClient, type InferClientMethods } from '../src'
import { BASE, browserFetch } from './server'

const greetEndpoints = {
  greet: createEndpoint(
    '/greeting/say-hello',
    { method: 'POST', body: z.object({ name: z.string() }) },
    (ctx) => ({ greeting: `Hello ${ctx.body.name}` }),
  ),
}
const greetPlugin: AuthPlugin<typeof greetEndpoints> = { id: 'greet', endpoints: greetEndpoints }

function makeAuth() {
  return createAuth({
    secret: 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM',
    baseURL: BASE,
    database: memoryAdapter(),
    plugins: [greetPlugin],
  })
}

describe('plugins and the client', () => {
  it('adds a server plugin method to the client with no other change', async () => {
    // Arrange
    const auth = makeAuth()
    const client = createAuthClient<typeof auth>({
      baseURL: BASE,
      fetch: browserFetch(auth as never),
      plugins: [{ id: 'greet', pathMethods: { '/greeting/say-hello': 'POST' } }],
    })

    // Act
    const result = await client.greeting.sayHello({ name: 'Ada' })

    // Assert
    expectTypeOf(result.data).toEqualTypeOf<{ greeting: string } | null>()
    expect(result.data).toEqual({ greeting: 'Hello Ada' })
  })

  it('omits serverOnly endpoints from inferred client methods', () => {
    // Arrange
    const runtimeFlag: boolean = false
    const endpoints = {
      publicPing: createEndpoint('/public/ping', { method: 'GET' }, () => ({ ok: true })),
      explicitPublic: createEndpoint(
        '/public/explicit',
        { method: 'POST', serverOnly: false },
        () => ({ ok: true }),
      ),
      dynamicFlag: createEndpoint(
        '/public/dynamic',
        { method: 'POST', serverOnly: runtimeFlag },
        () => ({ ok: true }),
      ),
      internalSecret: createEndpoint(
        '/internal/secret',
        { method: 'POST', serverOnly: true },
        () => ({ secret: 'x' }),
      ),
    }

    // Act
    type Methods = InferClientMethods<typeof endpoints>

    // Assert
    expectTypeOf<Methods>().toHaveProperty('public')
    expectTypeOf<Methods['public']>().toHaveProperty('ping')
    expectTypeOf<Methods['public']>().toHaveProperty('explicit')
    expectTypeOf<Methods['public']>().toHaveProperty('dynamic')
    expectTypeOf<'internal' extends keyof Methods ? true : false>().toEqualTypeOf<false>()
  })
})
