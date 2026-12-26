import { describe, expect, it } from 'vitest'
import { createAuth } from '../src/create-auth'
import { fakeAdapter, TEST_SECRET } from './fixtures/fake-adapter'
import { signedInUser } from './fixtures/session-helpers'

describe('getSession on the server API', () => {
  it('reads the session from headers alone, with no query', async () => {
    // Arrange
    const auth = createAuth({
      secret: TEST_SECRET,
      database: fakeAdapter(),
      baseURL: 'http://app.test',
    })
    const { cookie, user } = await signedInUser(await auth.$context)

    // Act
    const found = await auth.api.getSession({ headers: new Headers({ cookie }) })

    // Assert
    expect(found?.user.id).toBe(user.id)
  })

  it('returns null when there is no cookie', async () => {
    // Arrange
    const auth = createAuth({
      secret: TEST_SECRET,
      database: fakeAdapter(),
      baseURL: 'http://app.test',
    })

    // Act
    const found = await auth.api.getSession({ headers: new Headers() })

    // Assert
    expect(found).toBeNull()
  })
})
