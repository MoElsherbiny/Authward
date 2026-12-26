import { type ComponentType, createElement } from 'react'
import type { Kit } from '../../../tooling/ui-tests/kit'
import { click, type FakeClient, fakeClient, flush, render, submit, type } from './render'

type AnyComponent = ComponentType<Record<string, unknown>>

const handlers = (events: Record<string, (() => void) | undefined> = {}) =>
  Object.fromEntries(
    Object.entries(events).map(([name, run]) => [
      `on${name[0]?.toUpperCase()}${name.slice(1)}`,
      run,
    ]),
  )

/**
 * The React kit, for the tests every kit shares. It takes the package's exports: these tests
 * give their source, and the other kits compare themselves to the built package.
 */
export const reactKit = (exports: object): Kit<FakeClient> => ({
  fakeClient,
  flush,
  click,
  type,
  submit,
  async mount(name, { client, props, settings, events }) {
    const screens = exports as Readonly<Record<string, AnyComponent>>
    const Screen = screens[name] as AnyComponent
    const node = createElement(Screen, { ...props, ...handlers(events) })
    const provider = { client, ...settings }
    const { container, root } = await render(
      name === 'AuthPage'
        ? createElement(Screen, provider)
        : createElement(screens.AuthUIProvider as AnyComponent, provider, node),
    )
    return { root: container, unmount: () => root.unmount() }
  },
})
