import { createAuth } from '@authward/core'
import { describe, expect, it } from 'vitest'
import { memoryAdapter } from '../src/index'

const SECRET = 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM'

describe('memoryAdapter with createAuth', () => {
  it('answers the health check over HTTP and auth.api', async () => {
    // Arrange
    const auth = createAuth({ secret: SECRET, database: memoryAdapter() })

    // Act
    const http = await auth.handler(new Request('https://app.test/api/auth/ok'))
    const api = await auth.api.ok()

    // Assert
    expect(await http.json()).toEqual(api)
  })

  it('stores rows through the context store with ids and table names', async () => {
    // Arrange
    const database = memoryAdapter()
    const auth = createAuth({ secret: SECRET, database, models: { user: { modelName: 'users' } } })
    const { store } = await auth.$context

    // Act
    const user = await store.create('user', {
      name: 'Ada',
      email: 'ada@example.com',
      emailVerified: false,
    })

    // Assert
    expect(user?.id).toHaveLength(32)
    expect(database.dump().users).toHaveLength(1)
  })
})
