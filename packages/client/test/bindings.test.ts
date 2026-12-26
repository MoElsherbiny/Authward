import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { createRoot as solidRoot } from 'solid-js'
import { describe, expect, it } from 'vitest'
import { effectScope } from 'vue'
import { createAuthClient as reactClient } from '../src/react'
import { createAuthClient as solidClient } from '../src/solid'
import { createAuthClient as svelteClient } from '../src/svelte'
import { createAuthClient as vueClient } from '../src/vue'
import { BASE, browserFetch, makeServer, PASSWORD, type TestAuth } from './server'

// These clients belong to one visitor, so they may load outside a browser.
async function signedIn<C extends { signUp: { email: (input: never) => Promise<unknown> } }>(
  create: (options: { baseURL: string; fetch: typeof fetch; loadOnServer: true }) => C,
) {
  const client = create({ baseURL: BASE, fetch: browserFetch(makeServer()), loadOnServer: true })
  await client.signUp.email({ email: 'ada@example.com', password: PASSWORD, name: 'Ada' } as never)
  return client
}

describe('framework bindings', () => {
  it('react: a server render shows the session it is given', async () => {
    // Arrange
    const client = await signedIn((o) => reactClient<TestAuth>(o))
    const initial = (await client.getSession()).data
    // biome-ignore lint/correctness/noComponentHookFactories: a throwaway component for one render
    const Who = () =>
      createElement('p', null, client.useSession(initial).data?.user.email ?? 'nobody')

    // Act
    const html = renderToString(createElement(Who))

    // Assert
    expect(html).toBe('<p>ada@example.com</p>')
  })

  it('vue: useSession is a ref that follows the store', async () => {
    // Arrange
    const client = await signedIn((o) => vueClient<TestAuth>(o))
    const scope = effectScope()

    // Act
    const session = scope.run(() => client.useSession())
    await client.$session.refetch()

    // Assert
    expect(session?.value.data?.user.email).toBe('ada@example.com')
    scope.stop()
  })

  it('svelte: the session store sends its value at once and on change', async () => {
    // Arrange
    const client = await signedIn((o) => svelteClient<TestAuth>(o))
    const values: boolean[] = []

    // Act
    const stop = client.session.subscribe((state) => values.push(state.isPending))
    await client.$session.refetch()
    stop()

    // Assert
    expect(values[0]).toBe(true)
    expect(values.at(-1)).toBe(false)
  })

  it('solid: useSession is an accessor that follows the store', async () => {
    // Arrange
    const client = await signedIn((o) => solidClient<TestAuth>(o))

    // Act
    const { session, dispose } = solidRoot((dispose) => ({ session: client.useSession(), dispose }))
    await client.$session.refetch()

    // Assert
    expect(session().data?.user.email).toBe('ada@example.com')
    dispose()
  })

  it('keeps nested client paths working next to the extras', async () => {
    // Arrange
    const client = await signedIn((o) => reactClient<TestAuth>(o))

    // Act
    const result = await client.getSession()

    // Assert
    expect(result.data?.user.name).toBe('Ada')
  })
})
