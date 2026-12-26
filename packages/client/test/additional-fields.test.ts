import { type AuthPlugin, createAuth } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { createAuthClient } from '../src'
import { createAuthClient as reactClient } from '../src/react'
import { BASE, browserFetch, PASSWORD } from './server'

const roles: AuthPlugin<Record<never, never>, { user: { role: string } }> = {
  id: 'roles',
  schema: { user: { fields: { role: { type: 'string', defaultValue: 'member' } } } },
}

function makeAuth() {
  return createAuth({
    secret: 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM',
    baseURL: BASE,
    database: memoryAdapter(),
    emailAndPassword: { enabled: true },
    plugins: [roles],
    user: {
      additionalFields: {
        company: { type: 'string' },
        seats: { type: 'number', required: false },
      },
    },
  })
}
type TestAuth = ReturnType<typeof makeAuth>

describe('extra fields from the server to the client', () => {
  it('takes them at sign-up, returns them, and types both', async () => {
    const client = createAuthClient<TestAuth>({
      baseURL: BASE,
      fetch: browserFetch(makeAuth() as never),
    })

    const body = { name: 'Ada', email: 'ada@example.com', password: PASSWORD, company: 'Acme' }
    await client.signUp.email(body)
    await client.updateUser({ seats: 3 })
    const { data } = await client.getSession()

    expect(data?.user).toMatchObject({ company: 'Acme', seats: 3, role: 'member' })
    expectTypeOf(data?.user.company).toEqualTypeOf<string | undefined>()
    expectTypeOf(data?.user.seats).toEqualTypeOf<number | null | undefined>()
    expectTypeOf(data?.user.role).toEqualTypeOf<string | undefined>()
  })

  it('refuses a missing or misspelled field at compile time', () => {
    const client = reactClient<TestAuth>()
    type State = ReturnType<typeof client.useSession>
    type User = NonNullable<State['data']>['user']
    expectTypeOf<User['company']>().toEqualTypeOf<string>()
    expectTypeOf<User>().not.toHaveProperty('compnay')
    const typeOnly = () =>
      // @ts-expect-error company is required
      client.signUp.email({ name: 'Ada', email: 'a@example.com', password: PASSWORD })
    expectTypeOf(typeOnly).toBeFunction()
  })
})
