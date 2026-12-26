import { createComponent, type OutputEmitterRef, type Type } from '@angular/core'
import type { Kit } from '../../../tooling/ui-tests/kit'
import { ui } from './lib'
import { click, type FakeClient, fakeClient, flush, render, startApp, submit, type } from './render'

const screens = ui as unknown as Readonly<Record<string, Type<unknown>>>

/** The Angular kit, for the tests every kit shares. */
export const angularKit: Kit<FakeClient> = {
  fakeClient,
  flush,
  click,
  type,
  submit,
  async mount(name, { client, props, settings, events }) {
    const screen = screens[name] as Type<unknown>
    const provider = { client, ...settings }
    if (name === 'AuthPage') {
      const app = await startApp()
      const root = document.createElement('div')
      document.body.append(root)
      const ref = createComponent(screen, {
        environmentInjector: app.injector,
        hostElement: root.appendChild(document.createElement('ag-auth-page')),
      })
      for (const [key, value] of Object.entries(provider)) ref.setInput(key, value)
      app.attachView(ref.hostView)
      await flush(app)
      return { root, unmount: () => app.destroy() }
    }
    const { container, dispose, screen: instance } = await render(screen, props ?? {}, provider)
    for (const [event, run] of Object.entries(events ?? {})) {
      const output = (instance as Record<string, OutputEmitterRef<unknown>>)[event]
      if (!output) throw new Error(`${name} has no output for "${event}"`)
      if (run) output.subscribe(run)
    }
    return { root: container, unmount: dispose }
  },
}
