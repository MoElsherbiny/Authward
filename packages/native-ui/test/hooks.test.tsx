import type { ListBase, ListState } from '@authward/ui-core'
import type { ReactNode } from 'react'
import { Text } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SignIn, useListState } from '../src'
import { fakeClient, press, render } from './render'

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

function fakeList(): ListBase<string> & { readonly load: ReturnType<typeof vi.fn> } {
  const state = { status: 'ready', items: ['one', 'two'] } as unknown as ListState<string>
  return {
    load: vi.fn(async () => undefined),
    subscribe: () => () => undefined,
    get: () => state,
  } as unknown as ListBase<string> & { readonly load: ReturnType<typeof vi.fn> }
}

function Names(props: { readonly list: ListBase<string> }): ReactNode {
  const state = useListState(props.list)
  return <Text>{state.items.join(', ')}</Text>
}

describe('hooks and outside links (React Native)', () => {
  it('useListState loads a list once and reads its items', async () => {
    // Arrange
    const list = fakeList()
    // Act
    const { container } = await render(<Names list={list} />, { client: fakeClient() })
    // Assert
    expect(list.load).toHaveBeenCalledOnce()
    expect(container.textContent).toBe('one, two')
  })

  it('opens an https link outside the app when no onNavigate is given', async () => {
    // Arrange
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const { container } = await render(<SignIn />, {
      client: fakeClient(),
      links: { signUp: 'https://example.com/join' },
    })
    // Act
    await press(container.querySelector('[role="link"]'))
    // Assert
    expect(open).toHaveBeenCalledWith('https://example.com/join', '_blank', 'noopener')
  })
})
