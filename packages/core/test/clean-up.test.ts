import { describe, expect, it } from 'vitest'
import { emailAuth, PASSWORD, request, signUp } from './fixtures/email-auth'

describe('the clean-up job', () => {
  it('skips an account whose beforeDelete fails and still cleans the rest', async () => {
    // Arrange
    const { auth, adapter } = emailAuth({
      user: {
        deleteUser: {
          enabled: true,
          beforeDelete: () => {
            throw new Error('billing is down')
          },
        },
      },
    })
    await signUp(auth)
    const context = await auth.$context
    const past = new Date(Date.now() - 1000)
    const user = await context.store.findOne<{ id: string }>('user', [])
    for (const identifier of [`scheduled-delete:${user?.id}`, 'verify-email:x'])
      await context.store.create('verification', {
        identifier,
        valueHash: identifier,
        expiresAt: past,
      })
    await context.store.updateMany('session', [], { expiresAt: past })

    // Act
    const result = await auth.api.purgeExpired()

    // Assert
    expect(result).toEqual({
      deletedUsers: 0,
      deletedTokens: 1,
      deletedRows: 1,
      failedUsers: 1,
      more: false,
    })
    expect(adapter.tables.user).toHaveLength(1)
  })

  it('changes nothing when a database hook refuses the deletion', async () => {
    // Arrange
    const { auth, adapter } = emailAuth({
      databaseHooks: { user: { delete: { before: () => false } } },
    })
    const { cookie } = await signUp(auth)

    // Act
    const response = await auth.handler(
      request('/delete-user', { body: { password: PASSWORD }, cookie }),
    )

    // Assert
    expect(response.status).toBe(403)
    expect(adapter.tables.account).toHaveLength(1)
    expect(adapter.tables.session).toHaveLength(1)
  })
})
