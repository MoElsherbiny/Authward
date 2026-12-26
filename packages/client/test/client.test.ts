import { describe, expect, expectTypeOf, it } from 'vitest'
import { createAuthClient } from '../src'
import type { ClientResult } from '../src/fetch-types'
import { BASE, browserFetch, makeServer, PASSWORD, type TestAuth } from './server'

function setup(options: { loadOnServer?: boolean } = {}) {
  const auth = makeServer()
  const client = createAuthClient<TestAuth>({
    baseURL: BASE,
    fetch: browserFetch(auth),
    ...options,
  })
  return { auth, client }
}

describe('createAuthClient against a real server', () => {
  it('signs up, reads the session and signs out', async () => {
    // Arrange
    const { client } = setup()
    const email = 'ada@example.com'

    // Act
    const signUp = await client.signUp.email({ email, password: PASSWORD, name: 'Ada' })
    const session = await client.getSession()
    await client.signOut()
    const after = await client.getSession()

    // Assert
    expect(signUp.error).toBeNull()
    expect(session.data?.user.email).toBe(email)
    expect(session.data?.session.expiresAt).toBeInstanceOf(Date)
    expect(after.data).toBeNull()
  })

  it('returns typed errors instead of throwing', async () => {
    // Arrange
    const { client } = setup()

    // Act
    const result = await client.signIn.email({ email: 'nobody@example.com', password: PASSWORD })

    // Assert
    expect(result.data).toBeNull()
    expect(result.error).toMatchObject({ status: 401, code: 'INVALID_EMAIL_OR_PASSWORD' })
  })

  it('keeps the session store in step after sign-in', async () => {
    // Arrange
    const { client } = setup({ loadOnServer: true })
    await client.signUp.email({ email: 'grace@example.com', password: PASSWORD, name: 'Grace' })
    const seen: (string | undefined)[] = []
    client.$session.subscribe((state) => {
      if (!state.isPending) seen.push(state.data?.user.email)
    })
    await client.$session.refetch()

    // Act
    await client.signOut()
    await client.$session.refetch()

    // Assert
    expect(seen).toContain('grace@example.com')
    expect(seen.at(-1)).toBeUndefined()
  })

  it('infers methods and results from the server type', () => {
    // Arrange
    const { client } = setup()

    // Act
    type SignIn = Parameters<typeof client.signIn.email>[0]
    type Session = Awaited<ReturnType<typeof client.getSession>>

    // Assert
    expectTypeOf<SignIn>().toHaveProperty('email').toEqualTypeOf<string>()
    expectTypeOf<Session>().toExtend<ClientResult<unknown>>()
    expectTypeOf(client.$fetch).toBeFunction()
  })
})
