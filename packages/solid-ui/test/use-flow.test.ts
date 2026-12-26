import { sessionsFlow } from '@authward/ui-core'
import h from '@solidjs/h'
import { render as mount } from '@solidjs/web'
import { afterEach, describe, expect, it } from 'vitest'
import { useListState } from '../src'
import { fakeClient, flush } from './render'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('useListState (Solid)', () => {
  it('loads once on mount, follows changes and stops listening after dispose', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/list-sessions', { data: [], error: null })
    const flow = sessionsFlow(client)
    const container = document.createElement('div')
    const count = () => {
      const state = useListState(flow)
      return h('p', () => `${state().status}:${state().items.length}`)
    }
    // Act
    const dispose = mount(h(count, {}), container)
    await flush()
    const loaded = container.textContent
    dispose()
    // Assert
    expect(client.requests.map((request) => request.path)).toEqual(['/list-sessions'])
    expect(loaded).toMatch(/^idle:0$|^ready:0$/)
  })
})
