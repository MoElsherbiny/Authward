import { afterEach, describe, expect, it, vi } from 'vitest'
import { fail, ok } from '../../../tooling/ui-tests/kit'
import {
  ApiKeys,
  ChangePassword,
  DeleteAccount,
  LinkedAccounts,
  Passkeys,
  ProfileSettings,
  Sessions,
  SetPassword,
} from '../src'
import { button, byLabel, click, fakeClient, flush, render, submit, type } from './render'

afterEach(() => {
  document.body.replaceChildren()
})

const PASSPHRASE = 'a brand new long passphrase'
const said = (root: HTMLElement): string | undefined =>
  root.querySelector('[role="status"]')?.textContent?.trim()
const alerted = (root: HTMLElement): string | undefined =>
  root.querySelector('[role="alert"]')?.textContent?.trim()
/** Presses a button that asks to be pressed twice. */
async function confirm(root: HTMLElement, text: string): Promise<void> {
  await click(button(root, text))
  await click(button(root, 'Press again to confirm'))
  await flush()
}

describe('passwords and profile (Svelte)', () => {
  it('changes the password, keeps other devices when asked, and empties the fields', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(ChangePassword, {}, { client })
    // Act
    await type(byLabel(container, 'Current password'), 'the old one')
    await type(byLabel(container, 'New password'), PASSPHRASE)
    const meter = container.querySelector('[aria-live="polite"]')?.textContent
    await type(byLabel(container, 'Confirm password'), PASSPHRASE)
    await click(container.querySelector('input[type="checkbox"]'))
    await submit(container)
    // Assert
    expect(meter).toContain('Password strength')
    expect(client.requests[0]?.body).toEqual({
      currentPassword: 'the old one',
      newPassword: PASSPHRASE,
      revokeOtherSessions: false,
    })
    expect(said(container)).toBe('Your password is changed.')
    expect(byLabel(container, 'New password')?.value).toBe('')
  })

  it('sets a first password and shows that it is done', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(SetPassword, {}, { client })
    // Act
    await type(byLabel(container, 'New password'), PASSPHRASE)
    await type(byLabel(container, 'Confirm password'), PASSPHRASE)
    await submit(container)
    // Assert
    expect(container.querySelector('h2')?.textContent).toBe('Password set')
    expect(container.querySelector('form')).toBeNull()
  })

  it('saves the profile, and says how long to wait after too many tries', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/update-user', {
      data: null,
      error: { code: 'TOO_MANY_REQUESTS', status: 429, message: 'raw', retryAfter: 30 },
    })
    const user = { name: 'Ada', image: null }
    const { container } = await render(ProfileSettings, { user }, { client })
    // Act
    await type(byLabel(container, 'Name'), 'Ada L.')
    await type(byLabel(container, 'Picture link'), 'https://cdn.test/a.png')
    await submit(container)
    const refused = alerted(container)
    const wait = container.querySelector('p[aria-hidden="true"]')?.textContent
    await submit(container)
    // Assert
    expect(refused).toMatch(/Too many requests/)
    expect(wait).toMatch(/You can try again in/)
    expect(client.requests.at(-1)?.body).toEqual({
      name: 'Ada L.',
      image: 'https://cdn.test/a.png',
    })
    expect(said(container)).toBe('Your profile is saved.')
  })
})

describe('ways to sign in (Svelte)', () => {
  const github = { id: 'github', label: 'GitHub' }
  const google = { id: 'google', label: 'Google' }

  it('names each connected account, removes one and connects another', async () => {
    // Arrange
    const client = fakeClient()
    const accounts = ['credential', 'github', 'gitlab'].map((id) => ({ id, providerId: id }))
    client.reply('/list-accounts', ok(accounts))
    client.reply('/link-social', ok({ url: 'https://accounts.google.com/x' }))
    const navigate = vi.fn()
    const props = { providers: [github, google], navigate, callbackURL: '/account' }
    const { container } = await render(LinkedAccounts, props, { client })
    const names = [...container.querySelectorAll('li .ag-label, li .ag-item-text')].map((item) =>
      item.textContent?.trim(),
    )
    const offered = [button(container, 'Connect GitHub'), button(container, 'Connect Google')]
    // Act
    await click(button(container, 'Connect Google'))
    await flush()
    await confirm(container, 'Remove')
    // Assert
    expect(names).toEqual(expect.arrayContaining(['Password', 'GitHub', 'gitlab']))
    expect(offered.map(Boolean)).toEqual([false, true])
    expect(navigate).toHaveBeenCalledWith('https://accounts.google.com/x')
    expect(client.requests.map(({ path }) => path)).toContain('/unlink-account')
  })

  it('stays on the page when a provider cannot be connected', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/list-accounts', ok([]))
    client.reply('/link-social', fail('PROVIDER_NOT_FOUND', 404))
    const navigate = vi.fn()
    const features = { providers: [github] }
    const { container } = await render(LinkedAccounts, {}, { client, navigate, features })
    // Act
    await click(button(container, 'Connect GitHub'))
    await flush()
    // Assert
    expect(navigate).not.toHaveBeenCalled()
    expect(alerted(container)).not.toBe('')
  })

  it('adds, renames and removes passkeys', async () => {
    // Arrange
    const client = fakeClient()
    const rows = [
      { id: 'p1', name: 'Laptop', deviceType: 'multiDevice', backedUp: true },
      { id: 'p2', name: null, deviceType: 'singleDevice', backedUp: false },
    ]
    for (let i = 0; i < 4; i += 1) client.reply('/passkey/list-user-passkeys', ok(rows))
    const register = vi.fn(async () => ok({}))
    const { container } = await render(Passkeys, { register }, { client })
    const text = container.textContent
    // Act
    await type(byLabel(container, 'Passkey name'), 'Phone')
    await submit(container)
    await flush()
    const emptied = byLabel(container, 'Passkey name')?.value
    await click([...container.querySelectorAll('li button')].at(-2))
    await type(container.querySelector('li input'), 'Security key')
    await submit(container.querySelector('li:has(form)') as HTMLElement)
    await flush()
    await confirm(container, 'Remove')
    // Assert
    const body = (path: string) => client.requests.find((r) => r.path === path)?.body
    expect(text).toContain('Synced')
    expect(text).toContain('On one device')
    expect(register).toHaveBeenCalledWith({ name: 'Phone' })
    expect(emptied).toBe('')
    expect(body('/passkey/update-passkey')).toEqual({ id: 'p2', name: 'Security key' })
    expect(body('/passkey/delete-passkey')).toEqual({ id: 'p1' })
  })

  it('keeps the typed name when the passkey prompt is closed', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/passkey/list-user-passkeys', ok([]))
    const register = async () => fail('PASSKEY_PROMPT_FAILED', 0)
    const { container } = await render(Passkeys, { register }, { client })
    // Act
    await type(byLabel(container, 'Passkey name'), 'Phone')
    await submit(container)
    await flush()
    // Assert
    expect(container.textContent).toContain('No passkeys yet.')
    expect(byLabel(container, 'Passkey name')?.value).toBe('Phone')
    expect(alerted(container)).toContain('The passkey prompt was closed')
  })
})

describe('devices, keys and the account itself (Svelte)', () => {
  it('names a device by what is known of it, and signs out every other one', async () => {
    // Arrange
    const client = fakeClient()
    const at = '2026-12-01T10:00:00Z'
    const agents = ['Mozilla/5.0 Firefox/130', 'Mozilla/5.0 (Windows NT 10.0)', 'curl']
    const rows = agents.map((userAgent, i) => ({ id: `s${i}`, userAgent, createdAt: at }))
    client.reply('/list-sessions', ok(rows))
    const { container } = await render(Sessions, {}, { client })
    const text = container.textContent
    // Act
    await confirm(container, 'Sign out of all other devices')
    // Assert
    expect(text).toContain('Firefox')
    expect(text).toContain('Windows')
    expect(text).toContain('Unknown device')
    expect(client.requests.map(({ path }) => path)).toContain('/revoke-other-sessions')
  })

  it('shows what a key is good for, turns it on, gives it a new secret and deletes it', async () => {
    // Arrange
    const client = fakeClient()
    const at = '2027-01-31T10:00:00Z'
    const row = { id: 'k1', name: 'CI', start: 'ag_ab', enabled: false }
    const list = ok({ apiKeys: [{ ...row, expiresAt: at, lastUsedAt: at }] })
    for (let i = 0; i < 4; i += 1) client.reply('/api-key/list', list)
    client.reply('/api-key/rotate', ok({ key: 'ag_new_secret' }))
    const { container } = await render(ApiKeys, {}, { client })
    const detail = container.querySelector('li')?.textContent
    // Act
    await click(button(container, 'Turn on'))
    await flush()
    await confirm(container, 'New secret')
    const secret = container.querySelector('.ag-secret, code')?.textContent
    await click(button(container, 'I copied the key'))
    await confirm(container, 'Delete')
    // Assert
    const body = (path: string) => client.requests.find((r) => r.path === path)?.body
    expect(detail).toMatch(/ag_ab… · Off · Expires .+ · Last used/)
    expect(body('/api-key/update')).toEqual({ keyId: 'k1', enabled: true })
    expect(secret).toBe('ag_new_secret')
    expect(container.textContent).not.toContain('ag_new_secret')
    expect(body('/api-key/delete')).toEqual({ keyId: 'k1' })
  })

  it.each([
    ['email-sent', 'Check your email', undefined],
    ['scheduled', 'Your account will be deleted', '/bye'],
    ['deleted', 'Your account is deleted', '/bye'],
  ])('says what happens to the account after "%s"', async (outcome, title, href) => {
    // Arrange
    const client = fakeClient()
    client.reply('/delete-user', ok({ outcome }))
    const props = { requirePassword: true, confirmWord: 'GOODBYE', afterDeleteURL: '/bye' }
    const { container } = await render(DeleteAccount, props, { client })
    // Act
    await type(byLabel(container, 'Password'), 'my password')
    await type(byLabel(container, 'Confirmation'), 'GOODBYE')
    await submit(container)
    // Assert
    expect(container.querySelector('h2')?.textContent).toBe(title)
    expect(container.querySelector('a')?.getAttribute('href')).toBe(href)
  })
})
