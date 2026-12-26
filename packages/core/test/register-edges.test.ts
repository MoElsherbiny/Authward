import { describe, expect, it, vi } from 'vitest'
import type { AuthOptions } from '../src/options/types'
import { emailAuth, PASSWORD, request } from './fixtures/email-auth'

const body = { name: 'Ada', email: 'ada@example.com', password: PASSWORD }

function signUps(extra: Partial<AuthOptions> = {}) {
  const setup = emailAuth(extra)
  const post = async (over: Record<string, unknown> = {}) => {
    const response = await setup.auth.handler(
      request('/sign-up/email', { body: { ...body, ...over } }),
    )
    return { status: response.status, data: (await response.json()) as Record<string, unknown> }
  }
  return { ...setup, post }
}

describe('sign-up edge cases', () => {
  it('answers the user without a session when autoSignIn is off', async () => {
    // Arrange
    const { post, adapter } = signUps({ emailAndPassword: { enabled: true, autoSignIn: false } })

    // Act
    const { data } = await post({ image: 'https://example.com/a.png' })

    // Assert
    expect(data).toMatchObject({ signedIn: false, user: { image: 'https://example.com/a.png' } })
    expect(adapter.tables.session ?? []).toHaveLength(0)
  })

  it('answers FORBIDDEN when a database hook refuses the user', async () => {
    // Arrange
    const { post, adapter } = signUps({
      databaseHooks: { user: { create: { before: () => false } } },
    })

    // Act
    const { status } = await post()

    // Assert
    expect(status).toBe(403)
    expect(adapter.tables.account ?? []).toHaveLength(0)
  })

  it.each([
    [false, 422, 'USER_ALREADY_EXISTS'],
    [true, 200, undefined],
  ])(
    'treats losing a race for the email as taken (verification %s)',
    async (required, status, code) => {
      // Arrange
      const { post, adapter, auth } = signUps({
        emailAndPassword: { enabled: true, requireEmailVerification: required },
      })
      const context = await auth.$context
      const create = adapter.create.bind(adapter)
      let raced = false
      vi.spyOn(adapter, 'create').mockImplementation(async (args) => {
        if (args.model !== 'user' || raced) return create(args)
        raced = true
        await create({ model: 'user', data: { ...args.data, id: 'winner' } })
        const { AuthwardError } = await import('../src/domain/errors')
        throw new AuthwardError('CONFLICT')
      })

      // Act
      const result = await post()

      // Assert
      expect(result.status).toBe(status)
      expect(result.data.code).toBe(code)
      expect(await context.store.count('user')).toBe(1)
    },
  )
})
