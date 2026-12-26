import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthUIProvider, OrganizationMembers, TwoFactorSetup, UserButton } from '../src'
import { act } from './react-act'
import { byLabel, click, fakeClient, flush, render, type } from './render'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('screens whose props change', () => {
  it('manages the organization that is open now, and keeps typed text while nothing changed', async () => {
    // Arrange
    const client = fakeClient()
    const view = (id: string) => (
      <AuthUIProvider client={client}>
        <OrganizationMembers organizationId={id} roles={['member', 'admin']} />
      </AuthUIProvider>
    )
    const { container, root } = await render(view('org_acme'))
    await flush()
    await type(byLabel(container, 'Email'), 'half-typed')
    // Act
    await act(async () => root.render(view('org_acme')))
    const kept = byLabel(container, 'Email')?.value
    await act(async () => root.render(view('org_beta')))
    await flush()
    // Assert
    const lists = client.requests.filter((r) => r.path === '/organization/list-members')
    expect(kept).toBe('half-typed')
    expect(lists.map((r) => r.query?.organizationId)).toEqual(['org_acme', 'org_beta'])
    expect(byLabel(container, 'Email')?.value).toBe('')
  })

  it('shows two-step verification as on once the session says so', async () => {
    // Arrange
    const client = fakeClient()
    const view = (enabled: boolean) => (
      <AuthUIProvider client={client}>
        <TwoFactorSetup enabled={enabled} />
      </AuthUIProvider>
    )
    const { container, root } = await render(view(false))
    // Act
    await act(async () => root.render(view(true)))
    // Assert
    expect(container.querySelector('.ag-badge')?.textContent).toBe('On')
  })
})

describe('UserButton', () => {
  it('closes when someone presses or tabs elsewhere', async () => {
    // Arrange
    const { container } = await render(
      <AuthUIProvider client={fakeClient()}>
        <UserButton user={{ email: 'ada@example.com' }} />
        <button type="button" id="elsewhere">
          elsewhere
        </button>
      </AuthUIProvider>,
    )
    const trigger = container.querySelector('[aria-expanded]')
    const open = () => trigger?.getAttribute('aria-expanded')
    await click(trigger)
    const opened = open()
    // Act
    await act(async () => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    const pressed = open()
    await click(trigger)
    await act(async () => container.querySelector<HTMLElement>('#elsewhere')?.focus())
    // Assert
    expect([opened, pressed, open()]).toEqual(['true', 'false', 'false'])
  })
})

describe('a refused submit', () => {
  it('counts the wait down where screen readers are not told every second', async () => {
    // Arrange
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const client = fakeClient()
    const limited = { code: 'TOO_MANY_REQUESTS', status: 429, message: '', retryAfter: 3 }
    client.reply('/two-factor/enable', { data: null, error: limited })
    const { container } = await render(
      <AuthUIProvider client={client}>
        <TwoFactorSetup enabled={false} requirePassword={false} />
      </AuthUIProvider>,
    )
    // Act
    await click(container.querySelector('button'))
    const text = container.querySelector('[role="alert"]')?.textContent
    const line = container.querySelector('p[aria-hidden]')?.textContent
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000)
    })
    vi.useRealTimers()
    // Assert
    expect(text).toBe('Too many requests. Wait 3 seconds and try again.')
    expect(line).toBe('You can try again in 0:03.')
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('')
  })
})
