import h from '@solidjs/h'
import { render as mountSolid } from '@solidjs/web'
import type { Component } from 'solid-js'
import type { Kit } from '../../../tooling/ui-tests/kit'
import * as SolidUI from '../src'
import { click, type FakeClient, fakeClient, flush, submit, type } from './render'

// biome-ignore lint/suspicious/noExplicitAny: any screen, with its own props
type AnyComponent = Component<any>
const screens = SolidUI as unknown as Readonly<Record<string, AnyComponent>>

/** Callbacks take an argument: `h` reads a function without one as a reactive value. */
const handlers = (events: Record<string, (() => void) | undefined> = {}) =>
  Object.fromEntries(
    Object.entries(events).map(([name, run]) => [
      `on${name[0]?.toUpperCase()}${name.slice(1)}`,
      (_event: unknown) => run?.(),
    ]),
  )

/** The Solid kit, for the tests every kit shares. */
export const solidKit: Kit<FakeClient> = {
  fakeClient,
  flush,
  click,
  type,
  submit,
  async mount(name, { client, props, settings, events }) {
    const screen = screens[name] as AnyComponent
    const { navigate, passkey, ...plain } = settings ?? {}
    const go = navigate as ((url: string) => void) | undefined
    const provider = {
      client,
      ...plain,
      passkey,
      ...(go ? { navigate: (url: string) => go(url) } : {}),
    }
    const root = document.createElement('div')
    document.body.append(root)
    const node =
      name === 'AuthPage'
        ? h(screen, provider)
        : h(SolidUI.AuthUIProvider, provider, h(screen, { ...props, ...handlers(events) }))
    const unmount = mountSolid(node, root)
    await flush()
    return { root, unmount }
  },
}
