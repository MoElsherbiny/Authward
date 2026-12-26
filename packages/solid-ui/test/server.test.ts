// @vitest-environment node
import { authPageNames, resolveAuthPage } from '@authward/ui-core'
import { createRoot } from 'solid-js'
import { expect, it } from 'vitest'
import { AuthPage, AuthUIProvider } from '../src'

it('renders nothing on a server, instead of failing or asking for data', () => {
  // Arrange
  const requests: string[] = []
  const client = {
    $fetch: (async (request: { path: string }) => {
      requests.push(request.path)
      return { data: {}, error: null }
    }) as never,
  }
  const route = resolveAuthPage('/auth/sign-in', null, { pages: authPageNames })
  if (!route) throw new Error('no route')
  // Act
  const views = createRoot(() => [AuthUIProvider({ client }), AuthPage({ client, route })])
  // Assert
  expect(typeof document).toBe('undefined')
  expect(views).toEqual([null, null])
  expect(requests).toEqual([])
})
