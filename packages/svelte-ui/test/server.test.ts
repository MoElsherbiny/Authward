// @vitest-environment node
import { authPageNames, authwardStyles, resolveAuthPage } from '@authward/ui-core'
import { render } from 'svelte/server'
import { describe, expect, it } from 'vitest'
import { AuthPage, OrganizationMembers, SignIn, UserButton } from '../src'
import Harness from './Harness.svelte'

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
    const { body } = render(Harness, {
      props: { provider: { client, nonce: 'n1"><script>' }, screen: SignIn, props: {} },
    })
    // Assert
    expect(body).toContain(`<style nonce="n1script">${authwardStyles}</style>`)
    expect(body).toContain('autocomplete="current-password"')
  })

  it('asks the server nothing while it renders lists, menus and hosted pages', () => {
    // Arrange
    const route = resolveAuthPage('/auth/sign-in', 'next=/app', { pages: authPageNames })
    if (!route) throw new Error('no route')
    const provider = { client }
    const user = { email: 'a@b.co' }
    // Act
    const page = render(AuthPage, { props: { client, route } })
    render(Harness, { props: { provider, screen: OrganizationMembers, props: {} } })
    render(Harness, { props: { provider, screen: UserButton, props: { user } } })
    // Assert
    expect(page.body).toContain('data-page="sign-in"')
    expect(requests).toEqual([])
  })
})
