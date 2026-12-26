import { afterEach, expect, it } from 'vitest'

interface Client {
  requests: readonly { path: string; body?: unknown }[]
  reply(path: string, result: { data: unknown; error: null }): void
}
type Screen = 'TwoFactorSetup' | 'AcceptInvitation' | 'DeleteAccount' | 'Passkeys' | 'ChangeEmail'
interface Harness<C extends Client> {
  fakeClient(): C
  flush(): Promise<void>
  click(el: Element | null | undefined): Promise<void>
  type(el: Element | null, value: string): Promise<void>
  submit(container: HTMLElement): Promise<void>
  byLabel(container: HTMLElement, text: string): HTMLInputElement | null
  button(container: HTMLElement, text: string): HTMLButtonElement | undefined
  mount(screen: Screen, props: Record<string, unknown>, client: C): Promise<HTMLElement>
}

/** Exercises the same account security transitions through each renderer's DOM controls. */
export function securitySuite<C extends Client>(h: Harness<C>): void {
  const { fakeClient, mount, flush, click, type, byLabel, submit, button } = h
  afterEach(() => {
    document.body.replaceChildren()
  })

  it.each(['Accept', 'Decline'])('handles %s for a pending invitation', async (action) => {
    const client = fakeClient()
    client.reply('/organization/get-invitation', {
      data: {
        organizationName: 'Acme',
        status: 'pending',
        role: action === 'Accept' ? 'admin' : 'custom-role',
        ...(action === 'Accept' ? { inviterEmail: 'inviter@example.test' } : {}),
      },
      error: null,
    })
    const root = await mount(
      'AcceptInvitation',
      { invitationId: 'inv_1', continueURL: '/app' },
      client,
    )
    await flush()
    expect(root.textContent).toContain('Acme')
    await click(button(root, action))
    await flush()
    expect(root.textContent).toContain(
      action === 'Accept' ? 'You joined Acme' : 'Invitation declined',
    )
    if (action === 'Accept') expect(root.querySelector('a')?.getAttribute('href')).toBe('/app')
  })

  it('rejects a missing invitation identifier locally', async () => {
    const client = fakeClient()
    const root = await mount('AcceptInvitation', { invitationId: null }, client)
    await flush()
    expect(root.textContent).toContain('invitation doesn’t work')
    expect(client.requests).toHaveLength(0)
  })

  it('requires an explicit confirmation before deleting the account', async () => {
    const client = fakeClient()
    const root = await mount('DeleteAccount', {}, client)
    await type(byLabel(root, 'Confirmation'), 'delete')
    await submit(root)
    expect(client.requests).toHaveLength(0)
    await type(byLabel(root, 'Confirmation'), 'DELETE')
    await submit(root)
    expect(root.textContent).toContain('Your account is deleted')
  })

  it('presents pending approval instead of claiming deletion', async () => {
    const client = fakeClient()
    client.reply('/delete-user', { data: { outcome: 'email-sent' }, error: null })
    const root = await mount(
      'DeleteAccount',
      { requirePassword: true, confirmWord: 'ERASE' },
      client,
    )
    await type(byLabel(root, 'Password'), crypto.randomUUID())
    await type(byLabel(root, 'Confirmation'), 'ERASE')
    await submit(root)
    expect(root.textContent).toContain('Check your email to approve')
  })

  it('requires reauthentication before changing email', async () => {
    const client = fakeClient()
    const root = await mount(
      'ChangeEmail',
      { requirePassword: true, callbackURL: '/settings' },
      client,
    )
    await type(byLabel(root, 'New email'), 'new@example.test')
    await type(byLabel(root, 'Password'), crypto.randomUUID())
    await submit(root)
    expect(client.requests.some((r) => r.path === '/change-email')).toBe(true)
    expect(root.textContent).toContain('Check your email')
  })

  it('shows backup codes only after confirmation and clears them on acknowledgement', async () => {
    const client = fakeClient()
    const backupCodes = [crypto.randomUUID()]
    const totpURI = 'otpauth://totp/App:demo?secret=JBSWY3DPEHPK3PXP&issuer=App'
    client.reply('/two-factor/enable', { data: { totpURI, backupCodes }, error: null })
    const root = await mount('TwoFactorSetup', { enabled: false }, client)
    await click(button(root, 'Turn on'))
    await type(byLabel(root, 'Password'), crypto.randomUUID())
    await submit(root)
    expect(root.querySelector('.ag-codes')).toBeNull()
    await type(byLabel(root, 'Code'), '123 456')
    await submit(root)
    expect(root.querySelectorAll('.ag-codes li')).toHaveLength(1)
    await click(button(root, 'I saved my codes'))
    expect(root.querySelector('.ag-codes')).toBeNull()
    expect(root.querySelector('.ag-badge')?.textContent).toBe('On')
  })

  it('can cancel disabling the second factor before generating replacements', async () => {
    const client = fakeClient()
    client.reply('/two-factor/generate-backup-codes', {
      data: { backupCodes: [crypto.randomUUID()] },
      error: null,
    })
    const root = await mount('TwoFactorSetup', { enabled: true }, client)
    await click(button(root, 'Turn off'))
    await click(button(root, 'Cancel'))
    expect(client.requests).toHaveLength(0)
    await click(button(root, 'New backup codes'))
    await type(byLabel(root, 'Password'), crypto.randomUUID())
    await submit(root)
    expect(root.textContent).toContain('Save your backup codes')
  })

  it('renames a passkey and requires confirmation for removal', async () => {
    const client = fakeClient()
    const key = { id: 'k1', name: 'Laptop', deviceType: 'multiDevice', backedUp: true }
    for (const data of [[key], [{ ...key, name: 'Work' }], []])
      client.reply('/passkey/list-user-passkeys', { data, error: null })
    const root = await mount('Passkeys', {}, client)
    await flush()
    expect(root.textContent).toContain('Synced')
    await click(button(root, 'Rename'))
    await type(root.querySelector('li input'), 'Work')
    const form = root.querySelector('li')
    if (!form) throw new Error('Missing passkey item')
    await submit(form)
    await flush()
    expect(client.requests.find((r) => r.path === '/passkey/update-passkey')?.body).toEqual({
      id: 'k1',
      name: 'Work',
    })
    await click(button(root, 'Remove'))
    expect(client.requests.some((r) => r.path === '/passkey/delete-passkey')).toBe(false)
    await click(button(root, 'Press again to confirm'))
    await flush()
    expect(root.textContent).toContain('No passkeys yet.')
  })
}
