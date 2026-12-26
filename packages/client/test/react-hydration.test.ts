// @vitest-environment happy-dom
import { createElement } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAuthClient } from '../src/react'
import { act } from './react-act'

const ada = { user: { email: 'ada@example.com' } }

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
afterEach(() => {
  document.body.innerHTML = ''
})

function setup(answer: unknown) {
  const client = createAuthClient({
    baseURL: 'https://app.test',
    fetch: async () => Response.json(answer),
  })
  // biome-ignore lint/correctness/noComponentHookFactories: a throwaway component for one render
  const Who = ({ session }: { session?: unknown }) => {
    const { data, isPending } = client.useSession(session as never)
    const email = (data as typeof ada | null)?.user.email
    return createElement('p', null, isPending ? 'pending' : (email ?? 'nobody'))
  }
  return { client, Who }
}

async function hydrate(html: string, element: ReturnType<typeof createElement>) {
  const root = document.createElement('div')
  root.innerHTML = html
  document.body.append(root)
  const errors: unknown[] = []
  await act(async () => {
    hydrateRoot(root, element, { onRecoverableError: (error) => errors.push(error) })
  })
  return { root, errors }
}

describe('react hydration', () => {
  it('matches the server even when the session loaded before this part hydrates', async () => {
    const { client, Who } = setup(ada)
    await client.$session.refetch()

    const { root, errors } = await hydrate('<p>pending</p>', createElement(Who))

    expect(errors).toEqual([])
    expect(root.textContent).toBe('ada@example.com')
    client.$session.dispose()
  })

  it('shows the session the server read and then checks it', async () => {
    const { client, Who } = setup(null)
    const element = createElement(Who, { session: ada })
    const html = renderToString(element)

    const { root, errors } = await hydrate(html, element)

    expect(html).toBe('<p>ada@example.com</p>')
    expect(errors).toEqual([])
    await vi.waitFor(() => expect(client.$session.get().isRefetching).toBe(false))
    expect(client.$session.get().data).toBeNull()
    await act(async () => {})
    expect(root.textContent).toBe('nobody')
    client.$session.dispose()
  })
})
