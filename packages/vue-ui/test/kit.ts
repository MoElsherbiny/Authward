import { type Component, createApp, h } from 'vue'
import type { Kit } from '../../../tooling/ui-tests/kit'
import * as VueUI from '../src'
import { click, type FakeClient, fakeClient, flush, submit, type } from './render'

const screens = VueUI as unknown as Readonly<Record<string, Component>>

const handlers = (events: Record<string, (() => void) | undefined> = {}) =>
  Object.fromEntries(
    Object.entries(events).map(([name, run]) => [
      `on${name[0]?.toUpperCase()}${name.slice(1)}`,
      run,
    ]),
  )

/** The Vue kit, for the tests every kit shares. */
export const vueKit: Kit<FakeClient> = {
  fakeClient,
  flush,
  click,
  type,
  submit,
  async mount(name, { client, props, settings, events }) {
    const screen = screens[name] as Component
    const provider = { client, ...settings }
    const root = document.createElement('div')
    document.body.append(root)
    const app = createApp({
      render: () =>
        name === 'AuthPage'
          ? h(screen, provider)
          : h(VueUI.AuthUIProvider, provider, () => h(screen, { ...props, ...handlers(events) })),
    })
    app.mount(root)
    await flush()
    return { root, unmount: () => app.unmount() }
  },
}
