import { StrictMode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { AuthUIProvider, SignIn } from '../src'
import { fakeClient, flush, render } from './render'

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

it('prompts once in Strict Mode, and not again for equal settings', async () => {
  // Arrange
  const prompt = vi.fn()
  vi.stubGlobal('google', { accounts: { id: { initialize: vi.fn(), prompt, cancel: vi.fn() } } })
  const client = fakeClient()
  const screen = () => (
    <StrictMode>
      <AuthUIProvider client={client}>
        <SignIn oneTap={{ clientId: 'c' }} />
      </AuthUIProvider>
    </StrictMode>
  )
  // Act
  const { root } = await render(screen())
  for (let turn = 0; turn < 200 && prompt.mock.calls.length === 0; turn++) await flush()
  root.render(screen())
  for (let turn = 0; turn < 5; turn++) await flush()
  // Assert
  expect(prompt).toHaveBeenCalledTimes(1)
})
