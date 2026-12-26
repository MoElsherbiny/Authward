// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import type { ClientResult } from '../src/fetch-types'
import { createSessionStore } from '../src/session-store'

function loader(results: ClientResult<{ id: string } | null>[]) {
  return vi.fn(async () => results.shift() ?? { data: null, error: null })
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('createSessionStore', () => {
  it('loads lazily on the first subscriber and shares one request', async () => {
    // Arrange
    const load = loader([{ data: { id: 's1' }, error: null }])
    const store = createSessionStore({ load, channel: 'test-lazy' })

    // Act
    const before = load.mock.calls.length
    store.subscribe(() => {})
    await Promise.all([store.refetch(), store.refetch()])

    // Assert
    expect(before).toBe(0)
    expect(load).toHaveBeenCalledTimes(1)
    expect(store.get()).toEqual({
      data: { id: 's1' },
      error: null,
      isPending: false,
      isRefetching: false,
    })
    store.dispose()
  })

  it('keeps the error from a failed load', async () => {
    // Arrange
    const error = { status: 500, code: 'X', message: 'M' }
    const store = createSessionStore({
      load: loader([{ data: null, error }]),
      channel: 'test-error',
    })

    // Act
    await store.refetch()

    // Assert
    expect(store.get()).toEqual({ data: null, error, isPending: false, isRefetching: false })
    store.dispose()
  })

  it('tells other tabs, which refetch', async () => {
    // Arrange
    const here = createSessionStore({ load: loader([]), channel: 'test-tabs' })
    const otherLoad = loader([])
    const other = createSessionStore({ load: otherLoad, channel: 'test-tabs' })
    other.subscribe(() => {})
    await settle()
    otherLoad.mockClear()

    // Act
    await here.notifyChange()
    await vi.waitFor(() => expect(otherLoad).toHaveBeenCalled())

    // Assert
    expect(otherLoad).toHaveBeenCalledTimes(1)
    here.dispose()
    other.dispose()
  })

  it('refetches when the page becomes visible, unless turned off', async () => {
    // Arrange
    const onLoad = loader([])
    const offLoad = loader([])
    const on = createSessionStore({ load: onLoad, channel: 'test-focus-on' })
    const off = createSessionStore({
      load: offLoad,
      channel: 'test-focus-off',
      refetchOnFocus: false,
    })
    on.subscribe(() => {})
    off.subscribe(() => {})
    await settle()

    // Act
    document.dispatchEvent(new Event('visibilitychange'))
    await settle()

    // Assert
    expect(onLoad).toHaveBeenCalledTimes(2)
    expect(offLoad).toHaveBeenCalledTimes(1)
    on.dispose()
    off.dispose()
  })

  it('stops calling a listener after it unsubscribes', async () => {
    // Arrange
    const store = createSessionStore({ load: loader([]), channel: 'test-stop' })
    const listener = vi.fn()
    const stop = store.subscribe(listener)
    await settle()
    listener.mockClear()

    // Act
    stop()
    await store.refetch()

    // Assert
    expect(listener).not.toHaveBeenCalled()
    store.dispose()
  })
})
