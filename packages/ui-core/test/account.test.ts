import { describe, expect, it } from 'vitest'
import {
  changeEmailFlow,
  changePasswordFlow,
  deleteAccountFlow,
  imageUrl,
  profileFlow,
} from '../src'
import { fail, fakeClient, ok } from './fake-client'

describe('profileFlow', () => {
  it('saves a trimmed name and clears an empty picture', async () => {
    // Arrange
    const client = fakeClient()
    const flow = profileFlow(client, { name: 'Ada', image: 'https://a.test/me.png' })
    flow.setField('name', '  Ada L ')
    flow.setField('image', ' ')
    // Act
    const saved = await flow.submit()
    // Assert
    expect(saved).toBe(true)
    expect(client.requests[0]).toMatchObject({
      path: '/update-user',
      body: { name: 'Ada L', image: null },
    })
    expect(flow.get().notice).toBe('notices.profileSaved')
    expect(client.sessionChanges()).toBe(1)
  })

  it('refuses a picture link that is not http or carries a password', async () => {
    // Arrange
    const client = fakeClient()
    const flow = profileFlow(client, { name: 'Ada' })
    flow.setField('image', ['javascript', 'alert(1)'].join(':'))
    // Act
    await flow.submit()
    // Assert
    expect(flow.get().fieldErrors.image).toBe('fields.invalidImage')
    expect(client.requests).toHaveLength(0)
    expect(imageUrl('https://u:p@a.test/x.png')).toBe('fields.invalidImage')
    expect(imageUrl('not a url')).toBe('fields.invalidImage')
    expect(imageUrl(`https://a.test/${'x'.repeat(2050)}`)).toBe('fields.invalidImage')
    expect(imageUrl('http://a.test/x.png')).toBeNull()
  })
})

describe('changePasswordFlow', () => {
  it('sends the change and empties every field', async () => {
    // Arrange
    const client = fakeClient()
    const flow = changePasswordFlow(client)
    flow.setField('currentPassword', 'old passphrase')
    flow.setField('newPassword', 'new unique passphrase')
    flow.setField('confirmPassword', 'new unique passphrase')
    // Act
    await flow.submit({ revokeOtherSessions: true })
    // Assert
    expect(client.requests[0]?.body).toEqual({
      currentPassword: 'old passphrase',
      newPassword: 'new unique passphrase',
      revokeOtherSessions: true,
    })
    expect(flow.get().values).toEqual({ currentPassword: '', newPassword: '', confirmPassword: '' })
    expect(flow.get().notice).toBe('notices.passwordChanged')
    expect(flow.strength().score).toBe(0)
  })

  it('refuses reusing the current password and a mismatch', async () => {
    // Arrange
    const client = fakeClient()
    const flow = changePasswordFlow(client)
    flow.setField('currentPassword', 'same passphrase')
    flow.setField('newPassword', 'same passphrase')
    flow.setField('confirmPassword', 'other')
    // Act
    await flow.submit()
    // Assert
    expect(flow.get().fieldErrors).toEqual({
      newPassword: 'fields.samePassword',
      confirmPassword: 'fields.passwordsDontMatch',
    })
    expect(client.requests).toHaveLength(0)
  })

  it('empties the fields when the current password is wrong', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/change-password', fail('INVALID_PASSWORD'))
    const flow = changePasswordFlow(client)
    flow.setField('currentPassword', 'wrong one')
    flow.setField('newPassword', 'new unique passphrase')
    flow.setField('confirmPassword', 'new unique passphrase')
    // Act
    await flow.submit()
    // Assert
    expect(flow.get().error?.message).toBe('errors.invalidPassword')
    expect(flow.get().values.currentPassword).toBe('')
  })
})

describe('changeEmailFlow', () => {
  it('asks for the change with the password and callback', async () => {
    // Arrange
    const client = fakeClient()
    const flow = changeEmailFlow(client, { requirePassword: true, callbackURL: '/settings' })
    flow.setField('newEmail', ' new@example.com ')
    flow.setField('password', 'my passphrase')
    // Act
    await flow.submit()
    // Assert
    expect(client.requests[0]?.body).toEqual({
      newEmail: 'new@example.com',
      password: 'my passphrase',
      callbackURL: '/settings',
    })
    expect(flow.get().step).toBe('sent')
    expect(flow.get().values.password).toBe('')
  })

  it('needs the password when asked and shows server errors', async () => {
    // Arrange
    const client = fakeClient()
    const flow = changeEmailFlow(client, { requirePassword: true })
    flow.setField('newEmail', 'new@example.com')
    // Act
    await flow.submit()
    flow.setField('password', 'x')
    client.reply('/change-email', fail('SESSION_NOT_FRESH', 403))
    await flow.submit()
    // Assert
    expect(flow.get().error?.message).toBe('errors.signInAgain')
    expect(client.requests).toHaveLength(1)
  })

  it('sends no password when none is typed', async () => {
    // Arrange
    const client = fakeClient()
    const flow = changeEmailFlow(client)
    flow.setField('newEmail', 'new@example.com')
    // Act
    await flow.submit()
    // Assert
    expect(client.requests[0]?.body).toEqual({ newEmail: 'new@example.com' })
  })
})

describe('deleteAccountFlow', () => {
  it('sends nothing until the confirmation word matches', async () => {
    // Arrange
    const client = fakeClient()
    const flow = deleteAccountFlow(client, { requirePassword: true })
    flow.setField('confirmation', 'delete')
    // Act
    await flow.submit()
    // Assert
    expect(flow.get().fieldErrors).toEqual({
      confirmation: 'fields.confirmWord',
      password: 'fields.required',
    })
    expect(client.requests).toHaveLength(0)
    expect(flow.confirmWord).toBe('DELETE')
  })

  it('shows what the server did: deleted, waiting for the email, or scheduled', async () => {
    // Arrange
    const client = fakeClient()
    const now = deleteAccountFlow(client, { confirmWord: 'Ada' })
    const later = deleteAccountFlow(client, { callbackURL: '/bye' })
    now.setField('confirmation', 'Ada')
    later.setField('confirmation', 'DELETE')
    client.reply('/delete-user', ok({ status: true, outcome: 'deleted' }))
    client.reply('/delete-user', ok({ status: true, outcome: 'email-sent' }))
    client.reply('/delete-user', ok({ status: true, outcome: 'scheduled' }))
    // Act
    await now.submit()
    await later.submit()
    const signedOut = client.sessionChanges()
    const planned = deleteAccountFlow(client)
    planned.setField('confirmation', 'DELETE')
    await planned.submit()
    // Assert
    expect(now.get().step).toBe('deleted')
    expect(signedOut).toBe(1)
    expect(planned.get().step).toBe('scheduled')
    expect(later.get().step).toBe('sent')
    expect(client.requests[1]?.body).toEqual({ callbackURL: '/bye' })
  })

  it('shows a failure and empties the password', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/delete-user', fail('INVALID_PASSWORD'))
    const flow = deleteAccountFlow(client)
    flow.setField('confirmation', 'DELETE')
    flow.setField('password', 'wrong')
    // Act
    await flow.submit()
    // Assert
    expect(flow.get().error?.message).toBe('errors.invalidPassword')
    expect(flow.get().values.password).toBe('')
  })
})
