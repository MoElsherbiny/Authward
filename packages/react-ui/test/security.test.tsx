import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthUIProvider, LinkedAccounts, Passkeys, Sessions } from '../src'
import { button, byLabel, click, fakeClient, flush, render, type } from './render'

afterEach(() => {
  document.body.innerHTML = ''
})

const chrome = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit Chrome/120 Safari/537'
const session = (id: string, userAgent: string | null) => ({
  id,
  userId: 'u1',
  userAgent,
  ipAddress: null,
  expiresAt: '2027-01-01T00:00:00Z',
  createdAt: '2026-12-20T10:00:00Z',
  updatedAt: '2026-12-21T10:00:00Z',
})

describe('security screens', () => {
  it('sessions marks this device and signs another out only on the second press', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/list-sessions', {
      data: [session('s2', '<script>x</script>'), session('s1', chrome)],
      error: null,
    })
    client.reply('/list-sessions', { data: [session('s1', chrome)], error: null })
    const { container } = await render(
      <AuthUIProvider client={client}>
        <Sessions currentSessionId="s1" />
      </AuthUIProvider>,
    )
    await flush()
    // Act
    const rows = [...container.querySelectorAll('li')].map((li) => li.textContent)
    const signOut = button(container, 'Sign out')
    await click(signOut)
    const afterFirst = client.requests.filter((r) => r.path === '/revoke-session').length
    await click(signOut)
    await flush()
    // Assert
    expect(rows[0]).toContain('Chrome on macOS')
    expect(rows[1]).toContain('Unknown device')
    expect(container.innerHTML).not.toContain('<script>')
    expect(afterFirst).toBe(0)
    expect(client.requests.find((r) => r.path === '/revoke-session')?.body).toEqual({
      sessionId: 's2',
    })
    expect(container.textContent).toContain('No other devices are signed in.')
  })

  it('sessions signs out every other device after a second press', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/list-sessions', {
      data: [session('s1', chrome), session('s2', chrome)],
      error: null,
    })
    const { container } = await render(
      <AuthUIProvider client={client}>
        <Sessions currentSessionId="s1" />
      </AuthUIProvider>,
    )
    await flush()
    // Act
    await click(button(container, 'Sign out of all other devices'))
    await click(button(container, 'Press again to confirm'))
    await flush()
    // Assert
    expect(client.requests.some((r) => r.path === '/revoke-other-sessions')).toBe(true)
  })

  it('linked accounts keeps the last method and only opens https links', async () => {
    // Arrange
    const client = fakeClient()
    const account = { id: 'a1', providerId: 'credential', accountId: 'u1', scopes: [] }
    client.reply('/list-accounts', { data: [account], error: null })
    client.reply('/link-social', {
      data: { url: 'https://github.com/login', redirect: true },
      error: null,
    })
    client.reply('/link-social', { data: { url: 'http://evil.test', redirect: true }, error: null })
    const navigate = vi.fn()
    const { container } = await render(
      <AuthUIProvider client={client}>
        <LinkedAccounts providers={[{ id: 'github', label: 'GitHub' }]} navigate={navigate} />
      </AuthUIProvider>,
    )
    await flush()
    // Act
    await click(button(container, 'Remove'))
    await click(button(container, 'Press again to confirm'))
    await flush()
    const kept = container.textContent
    await click(button(container, 'Connect GitHub'))
    await flush()
    await click(button(container, 'Connect GitHub'))
    await flush()
    // Assert
    expect(kept).toContain('Add another way to sign in before removing this one.')
    expect(client.requests.some((r) => r.path === '/unlink-account')).toBe(false)
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenCalledWith('https://github.com/login')
  })

  it('passkeys adds, renames and removes', async () => {
    // Arrange
    const client = fakeClient()
    const key = { id: 'k1', name: 'Laptop', deviceType: 'multiDevice', backedUp: true }
    for (let i = 0; i < 3; i++) {
      client.reply('/passkey/list-user-passkeys', { data: [key], error: null })
    }
    const register = vi.fn(async () => ({ data: {}, error: null }))
    const { container } = await render(
      <AuthUIProvider client={client}>
        <Passkeys register={register} />
      </AuthUIProvider>,
    )
    await flush()
    // Act
    const synced = container.querySelector('li')?.textContent
    await click(button(container, 'Rename'))
    const field = container.querySelector('li input')
    await type(field, 'Work laptop')
    const renameForm = container.querySelector('li form')
    await click(renameForm?.querySelector('button[type="submit"]'))
    await flush()
    await type(byLabel(container, 'Passkey name'), 'Phone')
    await click(button(container, 'Add a passkey'))
    await flush()
    await click(button(container, 'Remove'))
    await click(button(container, 'Press again to confirm'))
    await flush()
    // Assert
    expect(synced).toContain('Synced')
    expect(client.requests.find((r) => r.path === '/passkey/update-passkey')?.body).toEqual({
      id: 'k1',
      name: 'Work laptop',
    })
    expect(register).toHaveBeenCalledWith({ name: 'Phone' })
    expect(client.requests.find((r) => r.path === '/passkey/delete-passkey')?.body).toEqual({
      id: 'k1',
    })
  })

  it('passkeys without a register function hides adding and shows the empty line', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/passkey/list-user-passkeys', { data: [], error: null })
    const { container } = await render(
      <AuthUIProvider client={client}>
        <Passkeys />
      </AuthUIProvider>,
    )
    await flush()
    // Assert
    expect(container.textContent).toContain('No passkeys yet.')
    expect(button(container, 'Add a passkey')).toBeUndefined()
  })
})
