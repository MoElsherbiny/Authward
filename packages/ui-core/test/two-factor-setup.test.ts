import { describe, expect, it, vi } from 'vitest'
import { totpSecret, twoFactorSetupFlow } from '../src'
import { fail, fakeClient, ok } from './fake-client'

const URI = 'otpauth://totp/Acme:ada%40example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DP&issuer=Acme'

describe('twoFactorSetupFlow', () => {
  it('turns on an authenticator app and shows backup codes once', async () => {
    // Arrange
    const client = fakeClient()
    client.reply(
      '/two-factor/enable',
      ok({ totpURI: URI, backupCodes: ['aaaa-1111', 'bbbb-2222'] }),
    )
    const flow = twoFactorSetupFlow(client, { enabled: false })
    // Act
    flow.start('enable')
    flow.setField('password', 'my passphrase')
    await flow.submitPassword()
    const scan = flow.get()
    flow.setField('code', '123 456')
    await flow.confirm()
    const backup = flow.get()
    const changesWhileCodesShow = client.sessionChanges()
    flow.finish()
    // Assert
    expect(scan.step).toBe('scan')
    expect(scan.data?.secret).toBe('JBSWY3DPEHPK3PXPJBSWY3DP')
    expect(scan.values.password).toBe('')
    expect(client.requests[1]?.body).toEqual({ code: '123456' })
    expect(backup.step).toBe('backup')
    expect(backup.data?.backupCodes).toEqual(['aaaa-1111', 'bbbb-2222'])
    expect(flow.get().step).toBe('on')
    expect(flow.get().data).toBeNull()
    expect(changesWhileCodesShow).toBe(0)
    expect(client.sessionChanges()).toBe(1)
  })

  it('turns on an email code method straight away and refuses a bad URI', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/two-factor/enable', ok({ totpURI: 'https://evil.test', backupCodes: ['c'] }))
    const flow = twoFactorSetupFlow(client, { enabled: false })
    // Act
    flow.start('enable', 'email-otp')
    flow.setField('password', 'pw')
    await flow.submitPassword()
    // Assert
    expect(client.requests[0]?.body).toEqual({ password: 'pw', method: 'email-otp' })
    expect(flow.get().step).toBe('backup')
    expect(flow.get().data?.totpURI).toBeUndefined()
    flow.finish()
    expect(flow.get().step).toBe('on')
  })

  it('turns off and makes new codes with the password', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/two-factor/generate-backup-codes', ok({ backupCodes: ['new-1'] }))
    const flow = twoFactorSetupFlow(client, { enabled: true })
    // Act
    flow.start('regenerate')
    flow.setField('password', 'pw')
    await flow.submitPassword()
    const codes = flow.get().data?.backupCodes
    flow.finish()
    flow.start('disable')
    flow.setField('password', 'pw')
    await flow.submitPassword()
    // Assert
    expect(codes).toEqual(['new-1'])
    expect(flow.get().step).toBe('off')
    expect(flow.get().notice).toBe('notices.twoFactorOff')
  })

  it('empties a wrong password or code and can be cancelled', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/two-factor/disable', fail('INVALID_PASSWORD'))
    client.reply('/two-factor/generate-backup-codes', fail('INVALID_PASSWORD'))
    client.reply('/two-factor/enable', fail('INVALID_PASSWORD'))
    client.reply('/two-factor/confirm', fail('INVALID_TWO_FACTOR_CODE'))
    const flow = twoFactorSetupFlow(client, { enabled: true })
    // Act
    for (const intent of ['disable', 'regenerate', 'enable'] as const) {
      flow.start(intent)
      flow.setField('password', 'wrong')
      await flow.submitPassword()
    }
    flow.setField('code', '000000')
    await flow.confirm()
    flow.cancel()
    // Assert
    expect(flow.get().values).toEqual({ password: '', code: '' })
    expect(flow.get().step).toBe('on')
  })
})

describe('twoFactorSetupFlow for a user without a password', () => {
  it('asks for none, and reads 8 digits from the link', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/two-factor/enable', ok({ totpURI: `${URI}&digits=8`, backupCodes: ['a'] }))
    const flow = twoFactorSetupFlow(client, { enabled: false, requirePassword: false })
    // Act
    flow.start('enable')
    await vi.waitFor(() => expect(flow.get().step).toBe('scan'))
    // Assert
    expect(client.requests[0]?.body).toEqual({ method: 'totp' })
    expect(flow.get().data?.digits).toBe(8)
  })
})

describe('totpSecret', () => {
  it('reads only a well-formed secret', () => {
    expect(totpSecret(URI)).toBe('JBSWY3DPEHPK3PXPJBSWY3DP')
    expect(totpSecret('otpauth://totp/x?secret=not*base32')).toBeNull()
    expect(totpSecret('otpauth://hotp/x?secret=JBSWY3DPEHPK3PXP')).toBeNull()
    expect(totpSecret(null)).toBeNull()
  })
})
