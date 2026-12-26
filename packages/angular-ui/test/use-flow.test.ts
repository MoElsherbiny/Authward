import {
  createEnvironmentInjector,
  provideZonelessChangeDetection,
  runInInjectionContext,
} from '@angular/core'
import { createApplication } from '@angular/platform-browser'
import { sessionsFlow } from '@authward/ui-core'
import { expect, it } from 'vitest'
import { ui } from './lib'
import { fakeClient, flush } from './render'

it('listState loads once, follows changes and stops listening after destroy', async () => {
  // Arrange
  const app = await createApplication({ providers: [provideZonelessChangeDetection()] })
  const injector = createEnvironmentInjector([], app.injector)
  const client = fakeClient()
  client.reply('/list-sessions', { data: [], error: null })
  const flow = sessionsFlow(client)
  let listeners = 0
  const watched = {
    ...flow,
    subscribe: (listener: Parameters<typeof flow.subscribe>[0]) => {
      listeners += 1
      const stop = flow.subscribe(listener)
      return () => {
        listeners -= 1
        stop()
      }
    },
  }
  // Act
  const state = runInInjectionContext(injector, () => ui.listState(watched))
  const first = state().status
  await flush(app)
  const loaded = `${state().status}:${state().items.length}`
  const during = listeners
  injector.destroy()
  // Assert
  expect(first).toMatch(/idle|loading/)
  expect(loaded).toBe('ready:0')
  expect(client.requests.map((request) => request.path)).toEqual(['/list-sessions'])
  expect([during, listeners]).toEqual([1, 0])
  app.destroy()
})
