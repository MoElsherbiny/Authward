import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthUIProvider, TwoFactorSetup } from '../src'
import { button, byLabel, click, fakeClient, flush, render, submit, type } from './render'

afterEach(() => {
  document.body.innerHTML = ''
})

const uri = 'otpauth://totp/App:ada?secret=JBSWY3DPEHPK3PXPJBSWY3DP&issuer=App'

describe('two-factor setup screen', () => {
  it('turns on with password, scan, code and backup codes, then forgets them', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/two-factor/enable', {
      data: { totpURI: uri, backupCodes: ['aaaa-1111', 'bbbb-2222'] },
      error: null,
    })
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    const { container } = await render(
      <AuthUIProvider client={client}>
        <TwoFactorSetup
          enabled={false}
          renderQr={(value) => <img alt="QR" src={`data:,${value.length}`} />}
        />
      </AuthUIProvider>,
    )
    // Act
    await click(button(container, 'Turn on'))
    await type(byLabel(container, 'Password'), 'Old-Pass-Phrase-2025')
    await submit(container)
    const scan = container.textContent
    const qr = container.querySelector('img[alt="QR"]')
    await type(byLabel(container, 'Code'), '123 456')
    await submit(container)
    const codes = [...container.querySelectorAll('.ag-codes li')].map((li) => li.textContent)
    await click(button(container, 'Copy'))
    await flush()
    const copied = button(container, 'Copied')
    await click(button(container, 'I saved my codes'))
    // Assert
    expect(scan).toContain('JBSWY3DPEHPK3PXPJBSWY3DP')
    expect(qr).not.toBeNull()
    expect(client.requests.find((r) => r.path === '/two-factor/confirm')?.body).toEqual({
      code: '123456',
    })
    expect(codes).toEqual(['aaaa-1111', 'bbbb-2222'])
    expect(writeText).toHaveBeenCalledWith('aaaa-1111\nbbbb-2222')
    expect(copied).toBeDefined()
    expect(container.textContent).not.toContain('aaaa-1111')
    expect(container.querySelector('.ag-badge')?.textContent).toBe('On')
  })

  it('turning off asks for the password and can be cancelled', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(
      <AuthUIProvider client={client}>
        <TwoFactorSetup enabled />
      </AuthUIProvider>,
    )
    // Act
    await click(button(container, 'Turn off'))
    await click(button(container, 'Cancel'))
    const cancelled = client.requests.length
    await click(button(container, 'Turn off'))
    await type(byLabel(container, 'Password'), 'Old-Pass-Phrase-2025')
    await submit(container)
    // Assert
    expect(cancelled).toBe(0)
    expect(client.requests.some((r) => r.path === '/two-factor/disable')).toBe(true)
    expect(container.querySelector('.ag-badge')?.textContent).toBe('Off')
  })

  it('new backup codes go straight to the codes screen', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/two-factor/generate-backup-codes', {
      data: { backupCodes: ['cccc-3333'] },
      error: null,
    })
    const { container } = await render(
      <AuthUIProvider client={client}>
        <TwoFactorSetup enabled />
      </AuthUIProvider>,
    )
    // Act
    await click(button(container, 'New backup codes'))
    await type(byLabel(container, 'Password'), 'Old-Pass-Phrase-2025')
    await submit(container)
    // Assert
    expect(container.querySelector('h2')?.textContent).toBe('Save your backup codes')
  })
})
