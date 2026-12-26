// @vitest-environment node
import { authPageNames, authwardStyles, resolveAuthPage } from '@authward/ui-core'
import { describe, expect, it } from 'vitest'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { AuthPage, AuthUIProvider, OrganizationMembers, SignIn, UserButton } from '../src'

const requests: string[] = []
const client = {
  $fetch: (async (request: { path: string }) => {
    requests.push(request.path)
    return { data: {}, error: null }
  }) as never,
}

describe('rendering on a server', () => {
  it('writes the stylesheet as CSS, not as escaped text', async () => {
    // Arrange
    const app = createSSRApp({
      render: () => h(AuthUIProvider, { client, nonce: 'n1' }, () => h(SignIn)),
    })
    // Act
    const html = await renderToString(app)
    // Assert
    expect(html).toContain(`<style nonce="n1">${authwardStyles}</style>`)
    expect(html).toContain('autocomplete="current-password"')
  })

  it('asks the server nothing while it renders lists, menus and hosted pages', async () => {
    // Arrange
    const route = resolveAuthPage('/auth/sign-in', 'next=/app', { pages: authPageNames })
    if (!route) throw new Error('no route')
    const lists = () => [h(OrganizationMembers), h(UserButton, { user: { email: 'a@b.co' } })]
    // Act
    const page = await renderToString(
      createSSRApp({ render: () => h(AuthPage, { client, route }) }),
    )
    await renderToString(createSSRApp({ render: () => h(AuthUIProvider, { client }, lists) }))
    // Assert
    expect(page).toContain('data-page="sign-in"')
    expect(requests).toEqual([])
  })
})
