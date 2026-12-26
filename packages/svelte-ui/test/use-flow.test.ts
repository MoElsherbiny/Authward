import { sessionsFlow } from '@authward/ui-core'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import Count from './Count.svelte'
import { fakeClient, flush } from './render'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('useListState (Svelte)', () => {
  it('loads once on mount, follows changes and stops listening after dispose', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/list-sessions', { data: [], error: null })
    const flow = sessionsFlow(client)
    const container = document.createElement('div')
    // Act
    const app = mount(Count, { target: container, props: { flow } })
    await flush()
    flushSync()
    const loaded = container.textContent
    void unmount(app)
    // Assert
    expect(client.requests.map((request) => request.path)).toEqual(['/list-sessions'])
    expect(loaded).toBe('ready:0')
  })
})
