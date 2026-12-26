import { describe, expectTypeOf, it } from 'vitest'
import { createAuth } from '../src/create-auth'
import type { OkResult } from '../src/endpoints/ok'
import { fakeAdapter, TEST_SECRET } from './fixtures/fake-adapter'
import { testPlugin } from './fixtures/test-plugin'

const auth = createAuth({ secret: TEST_SECRET, database: fakeAdapter(), plugins: [testPlugin()] })
const bare = createAuth({ secret: TEST_SECRET, database: fakeAdapter() })

describe('auth.api types', () => {
  it('types core and plugin endpoint results', () => {
    expectTypeOf(auth.api.ok()).resolves.toEqualTypeOf<OkResult>()
    expectTypeOf(auth.api.greet({ body: { name: 'Ada' } })).resolves.toEqualTypeOf<{
      greeting: string
    }>()
  })

  it('types the body from the schema and requires it', () => {
    expectTypeOf(auth.api.greet)
      .parameter(0)
      .toHaveProperty('body')
      .toEqualTypeOf<{ name: string }>()
    const typeOnly = () =>
      // @ts-expect-error the body is required for an endpoint with a body schema
      auth.api.greet()
    expectTypeOf(typeOnly).toBeFunction()
  })

  it('returns a Response when asResponse is true', () => {
    expectTypeOf(auth.api.ok({ asResponse: true })).resolves.toEqualTypeOf<Response>()
  })

  it('has only core endpoints without plugins', () => {
    expectTypeOf(bare.api).toHaveProperty('ok')
    // @ts-expect-error no plugin adds greet here
    void bare.api.greet
  })

  it('preserves serverOnly in the Endpoint type while keeping serverOnly endpoints on auth.api', () => {
    expectTypeOf(bare.api.getAccessToken).toBeFunction()
    expectTypeOf(bare.api.refreshToken).toBeFunction()
    expectTypeOf(auth.api.internal()).resolves.toEqualTypeOf<{ internal: boolean }>()
  })
})

describe('returnHeaders types', () => {
  it('returns the result with its headers', () => {
    expectTypeOf(bare.api.ok({ returnHeaders: true })).resolves.toEqualTypeOf<{
      readonly data: OkResult
      readonly headers: Headers
    }>()
  })
})
