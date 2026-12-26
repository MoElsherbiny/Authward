import { describe, expect, it } from 'vitest'
import type { ChangeEmailConfirmationData } from '../src/options/email-password-types'
import type { AuthOptions } from '../src/options/types'
import { confirmLink, emailAuth, PASSWORD, request, signUp } from './fixtures/email-auth'

/** Signs Ada up with a verified address where the current address must approve a change. */
async function approving(extra: Partial<AuthOptions> = {}) {
  const confirmations: ChangeEmailConfirmationData[] = []
  const setup = emailAuth({
    ...extra,
    user: {
      changeEmail: {
        enabled: true,
        sendChangeEmailConfirmation: (data) => void confirmations.push(data),
      },
    },
  })
  const { cookie } = await signUp(setup.auth)
  const row = setup.adapter.tables.user?.[0]
  if (row) row.emailVerified = true
  await setup.auth.handler(request('/change-email', { cookie, body: { newEmail: 'new@b.co' } }))
  return { ...setup, url: confirmations[0]?.url ?? '' }
}

describe('email change approval: edge cases', () => {
  it('applies the change at once when no verification email is set up', async () => {
    // Arrange
    const { auth, adapter, outbox, url } = await approving({
      emailVerification: { sendVerificationEmail: undefined },
    })

    // Act
    const response = await auth.handler(confirmLink(url))

    // Assert
    expect(response.status).toBe(200)
    expect(adapter.tables.user?.[0]).toMatchObject({ email: 'new@b.co', emailVerified: false })
    expect(outbox.notices.map((notice) => notice.event)).toContain('email-changed')
  })

  it('answers the same when the new address was taken meanwhile, and changes nothing', async () => {
    // Arrange
    const { auth, adapter, outbox, url } = await approving()
    await signUp(auth, 'new@b.co', PASSWORD)
    const sentBefore = outbox.verification.length

    // Act
    const response = await auth.handler(confirmLink(url))

    // Assert
    expect(response.status).toBe(200)
    expect(adapter.tables.user?.[0]).toMatchObject({ email: 'ada@example.com' })
    expect(outbox.verification.length).toBe(sentBefore)
  })

  it('refuses a made-up link with INVALID_TOKEN when there is no callback URL', async () => {
    // Arrange
    const { auth } = await approving()

    // Act
    const response = await auth.handler(request('/change-email/confirm?token=not-a-real-token'))
    const body = (await response.json()) as { code: string }

    // Assert
    expect(response.status).toBe(400)
    expect(body.code).toBe('INVALID_TOKEN')
  })

  it('sends a bad delete link back to the callback URL with an error', async () => {
    // Arrange
    const { auth } = emailAuth()

    // Act
    const response = await auth.handler(
      request('/delete-user/callback?token=not-a-real-token&callbackURL=/goodbye'),
    )

    // Assert
    expect(response.headers.get('location')).toBe('/goodbye?error=INVALID_TOKEN')
  })
})
