import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { memoryTokens } from '../src/index'
import { createExpoClient } from '../src/react'
import { BASE, expoAuth, jarFetch } from './harness'

describe('createExpoClient from @authward/expo/react', () => {
  it('has useSession, next to everything the plain client has', async () => {
    // Arrange
    const { auth } = expoAuth(undefined, { emailAndPassword: { enabled: true } })
    const client = createExpoClient<typeof auth>({
      baseURL: BASE,
      tokens: memoryTokens(),
      fetch: jarFetch(auth).fetch,
    })
    await client.$fetch({
      path: '/sign-up/email',
      method: 'POST',
      body: { name: 'Ada', email: 'ada@example.com', password: 'correct horse battery staple' },
    })
    await client.$session.refetch()
    const held = client.$session.get().data
    // biome-ignore lint/correctness/noComponentHookFactories: a throwaway component for one render
    const Who = () => createElement('p', null, String(client.useSession(held).data?.user.email))

    // Act: a first render shows the session it is given, and the store takes over after it.
    const html = renderToString(createElement(Who))

    // Assert
    expect(html).toBe('<p>ada@example.com</p>')
    expect(await client.expo.hasToken()).toBe(true)
  })
})
