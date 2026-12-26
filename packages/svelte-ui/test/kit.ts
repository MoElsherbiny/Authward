import { type Component, mount as mountSvelte, unmount } from 'svelte'
import type { Kit } from '../../../tooling/ui-tests/kit'
import * as SvelteUI from '../src'
import Harness from './Harness.svelte'
import { click, type FakeClient, fakeClient, flush, submit, type } from './render'

// biome-ignore lint/suspicious/noExplicitAny: any screen, with its own props
type AnyScreen = Component<any>
const screens = SvelteUI as unknown as Readonly<Record<string, AnyScreen>>

const handlers = (events: Record<string, (() => void) | undefined> = {}) =>
  Object.fromEntries(Object.entries(events).map(([name, run]) => [`on${name.toLowerCase()}`, run]))

/** The Svelte kit, for the tests every kit shares. */
export const svelteKit: Kit<FakeClient> = {
  fakeClient,
  flush,
  click,
  type,
  submit,
  async mount(name, { client, props, settings, events }) {
    const screen = screens[name] as AnyScreen
    const provider = { client, ...settings }
    const root = document.createElement('div')
    document.body.append(root)
    const app =
      name === 'AuthPage'
        ? mountSvelte(screen, { target: root, props: provider })
        : mountSvelte(Harness, {
            target: root,
            props: { provider, screen, props: { ...props, ...handlers(events) } },
          })
    await flush()
    return { root, unmount: () => void unmount(app) }
  },
}
