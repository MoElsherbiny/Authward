// @vitest-environment node
import { authPageNames, authwardStyles, resolveAuthPage } from '@authward/ui-core'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AuthPage, AuthUIProvider, OrganizationMembers, SignIn } from '../src'

const requests: string[] = []
const client = {
  $fetch: (async (request: { path: string }) => {
    requests.push(request.path)
    return { data: {}, error: null }
  }) as never,
}

describe('rendering on a server', () => {
  it('writes the stylesheet as CSS, not as escaped text', () => {
    // Act
    const html = renderToString(
      <AuthUIProvider client={client} nonce="n1">
        <SignIn />
      </AuthUIProvider>,
    )
    // Assert
    expect(html).toContain(`<style nonce="n1">${authwardStyles}</style>`)
    expect(html).toContain('autoComplete="current-password"')
  })

  it('asks the server nothing while it renders lists and hosted pages', () => {
    // Arrange
    const route = resolveAuthPage('/auth/sign-in', 'next=/app', { pages: authPageNames })
    if (!route) throw new Error('no route')
    // Act
    const page = renderToString(<AuthPage client={client} route={route} />)
    renderToString(
      <AuthUIProvider client={client}>
        <OrganizationMembers />
      </AuthUIProvider>,
    )
    // Assert
    expect(page).toContain('data-page="sign-in"')
    expect(requests).toEqual([])
  })
})
