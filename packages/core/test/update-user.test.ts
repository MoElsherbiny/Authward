import { describe, expect, it } from 'vitest'
import { emailAuth, request, signUp } from './fixtures/email-auth'

type UserBody = { user: { name: string; image: string | null; email: string; nickname?: string } }

function setup() {
  return emailAuth({
    user: { additionalFields: { nickname: { type: 'string', required: false } } },
  })
}

describe('update user', () => {
  it('changes the name, avatar and extra fields and shows them in the session', async () => {
    // Arrange
    const { auth } = setup()
    const { cookie } = await signUp(auth)

    // Act
    const response = await auth.handler(
      request('/update-user', {
        cookie,
        body: { name: 'Ada L.', image: 'https://cdn.example.com/ada.png', nickname: 'al' },
      }),
    )
    const session = (await (
      await auth.handler(request('/get-session', { cookie }))
    ).json()) as UserBody

    // Assert
    expect(response.status).toBe(200)
    expect(((await response.json()) as UserBody).user.name).toBe('Ada L.')
    expect(session.user).toMatchObject({
      name: 'Ada L.',
      image: 'https://cdn.example.com/ada.png',
      nickname: 'al',
    })
  })

  it('never changes the email, verification or id from the body', async () => {
    // Arrange
    const { auth, adapter } = setup()
    const { cookie } = await signUp(auth)
    const before = { ...adapter.tables.user?.[0] }

    // Act
    const response = await auth.handler(
      request('/update-user', {
        cookie,
        body: { name: 'Eve', email: 'eve@evil.test', emailVerified: true, id: 'admin' },
      }),
    )

    // Assert
    expect(response.status).toBe(200)
    expect(adapter.tables.user?.[0]).toMatchObject({
      id: before.id,
      email: 'ada@example.com',
      emailVerified: false,
      name: 'Eve',
    })
  })

  it('refuses a signed-out caller, an empty update and a script link', async () => {
    // Arrange
    const { auth } = setup()
    const { cookie } = await signUp(auth)

    // Act
    const anonymous = await auth.handler(request('/update-user', { body: { name: 'X' } }))
    const empty = await auth.handler(request('/update-user', { cookie, body: {} }))
    const script = await auth.handler(
      request('/update-user', { cookie, body: { image: 'javascript:alert(1)' } }),
    )

    // Assert
    expect(anonymous.status).toBe(401)
    expect(empty.status).toBe(400)
    expect(script.status).toBe(400)
  })

  it('removes the avatar with null', async () => {
    // Arrange
    const { auth, adapter } = setup()
    const { cookie } = await signUp(auth)
    await auth.handler(
      request('/update-user', { cookie, body: { image: 'https://cdn.example.com/a.png' } }),
    )

    // Act
    await auth.handler(request('/update-user', { cookie, body: { image: null } }))

    // Assert
    expect(adapter.tables.user?.[0]?.image).toBeNull()
  })
})
