import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { createSSRApp, h } from 'vue'
import { renderToString as renderVue } from 'vue/server-renderer'
import { createAuthClient as reactClient } from '../src/react'
import { createSessionStore } from '../src/session-store'
import { createAuthClient as vueClient } from '../src/vue'

interface Data {
  readonly user: { readonly email: string }
}
const ada = { user: { email: 'ada@example.com' } }
const text = (state: { data: unknown; isPending: boolean }) =>
  state.isPending ? 'pending' : ((state.data as Data | null)?.user.email ?? 'nobody')

describe('server rendering with a shared client', () => {
  it('vue: never loads the session', async () => {
    const fetch = vi.fn(async () => Response.json(null))
    const client = vueClient({ baseURL: 'https://app.test', fetch })
    const app = () =>
      createSSRApp({
        setup() {
          // biome-ignore lint/correctness/useHookAtTopLevel: a Vue composable, not a React hook
          const session = client.useSession()
          return () => h('p', text(session.value))
        },
      })

    const first = await renderVue(app())
    const second = await renderVue(app())

    expect([first, second]).toEqual(['<p>pending</p>', '<p>pending</p>'])
    expect(fetch).not.toHaveBeenCalled()
  })

  it('keeps a listener added on the server out of the store', () => {
    const store = createSessionStore<Data>({ load: async () => ({ data: null, error: null }) })
    const listener = vi.fn()
    store.subscribe(listener)
    store.set({ data: null, error: null, isPending: false, isRefetching: false })
    expect(listener).not.toHaveBeenCalled()
  })

  it('renders the session it is given without sharing it with the next visitor', async () => {
    const react = reactClient({ baseURL: 'https://app.test' })
    // biome-ignore lint/correctness/noComponentHookFactories: a throwaway component for one render
    const Who = ({ session }: { session?: unknown }) =>
      createElement('p', null, text(react.useSession(session as never)))
    const vue = vueClient({ baseURL: 'https://app.test' })
    const app = (session?: unknown) =>
      createSSRApp({
        setup() {
          // biome-ignore lint/correctness/useHookAtTopLevel: a Vue composable, not a React hook
          const state = vue.useSession(session as never)
          return () => h('p', text(state.value))
        },
      })

    expect(renderToString(createElement(Who, { session: ada }))).toBe('<p>ada@example.com</p>')
    expect(renderToString(createElement(Who, {}))).toBe('<p>pending</p>')
    expect(await renderVue(app(ada))).toBe('<p>ada@example.com</p>')
    expect(await renderVue(app())).toBe('<p>pending</p>')
  })

  it('loads for a client made for one visitor', async () => {
    const load = vi.fn(async () => ({ data: ada, error: null }))
    const store = createSessionStore<Data>({ load, loadOnServer: true })
    store.subscribe(() => {})
    await store.refetch()
    expect(load).toHaveBeenCalledOnce()
    expect(store.get().data).toEqual(ada)
    store.dispose()
  })

  it('opens no channel until it is needed, and never holds a Node.js process open', async () => {
    const opened: { unref: ReturnType<typeof vi.fn> }[] = []
    vi.stubGlobal(
      'BroadcastChannel',
      class {
        unref = vi.fn()
        constructor() {
          opened.push(this)
        }
        addEventListener() {}
        postMessage() {}
        close() {}
      },
    )
    const load = async () => ({ data: null, error: null })
    const shared = createSessionStore<Data>({ load })
    shared.subscribe(() => {})
    await shared.notifyChange()
    const beforeUse = opened.length

    createSessionStore<Data>({ load, loadOnServer: true }).subscribe(() => {})

    expect(beforeUse).toBe(0)
    expect(opened).toHaveLength(1)
    expect(opened[0]?.unref).toHaveBeenCalledOnce()
    vi.unstubAllGlobals()
  })
})
