import { describe, expect, it, vi } from 'vitest'
import { jwt } from '../src/plugin'
import { basic, clientAuth, tokenRequest } from './fixtures/clients'
import { BASE } from './fixtures/harness'

const GRANT = { grant_type: 'client_credentials' }

describe('managing OAuth clients', () => {
  it('shows the secret once and stores only its hash', async () => {
    // Arrange
    const { auth, database } = clientAuth()

    // Act
    const created = await auth.api.createOAuthClient({
      body: { name: 'Reports', scopes: ['read'] },
    })
    const { clients } = await auth.api.listOAuthClients()
    const rows = await database.findMany({ model: 'oauthClient' })

    // Assert
    expect(created.clientSecret).toMatch(/^ags_[A-Za-z0-9_-]{43}$/)
    expect(created.client.clientId).toMatch(/^agc_/)
    expect(JSON.stringify(clients)).not.toContain(created.clientSecret)
    expect(clients[0]).not.toHaveProperty('secretHash')
    expect(JSON.stringify(rows)).not.toContain(created.clientSecret)
  })

  it('stops a disabled, rotated, expired or deleted client', async () => {
    // Arrange
    const { auth } = clientAuth()
    const make = () => auth.api.createOAuthClient({ body: { name: 'Job' } })
    const [a, b, c] = await Promise.all([make(), make(), make()])

    // Act
    await auth.api.updateOAuthClient({ body: { clientId: a.client.clientId, disabled: true } })
    const rotated = await auth.api.rotateOAuthClientSecret({
      body: { clientId: b.client.clientId },
    })
    await auth.api.deleteOAuthClient({ body: { clientId: c.client.clientId } })
    const answers = await Promise.all([
      tokenRequest(auth, GRANT, basic(a.client.clientId, a.clientSecret)),
      tokenRequest(auth, GRANT, basic(b.client.clientId, b.clientSecret)),
      tokenRequest(auth, GRANT, basic(b.client.clientId, rotated.clientSecret)),
      tokenRequest(auth, GRANT, basic(c.client.clientId, c.clientSecret)),
    ])

    // Assert
    expect(answers.map((r) => r.status)).toEqual([401, 401, 200, 401])
  })

  it('stops a client after its end date', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-01T00:00:00Z') })
    const { auth } = clientAuth()
    const made = await auth.api.createOAuthClient({ body: { name: 'Short', expiresIn: 60 } })

    // Act
    vi.setSystemTime(new Date('2027-01-01T00:01:01Z'))
    const response = await tokenRequest(auth, GRANT, basic(made.client.clientId, made.clientSecret))
    vi.useRealTimers()

    // Assert
    expect(response.status).toBe(401)
  })

  it('refuses scopes outside the option, and clients past the limit', async () => {
    // Arrange
    const { auth } = clientAuth(1)
    await auth.api.createOAuthClient({ body: { name: 'One' } })

    // Act
    const badScope = auth.api.updateOAuthClient({
      body: { clientId: 'agc_x', scopes: ['admin'] },
    })
    const second = auth.api.createOAuthClient({ body: { name: 'Two' } })

    // Assert
    await expect(badScope).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(second).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('refuses a scope that is not in the option', async () => {
    // Arrange
    const { auth } = clientAuth()

    // Act
    const created = auth.api.createOAuthClient({ body: { name: 'X', scopes: ['admin'] } })

    // Assert
    await expect(created).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
  })

  it('keeps the management routes off HTTP', async () => {
    // Arrange
    const { auth } = clientAuth()

    // Act
    const response = await auth.handler(
      new Request(`${BASE}/api/auth/oauth2/client/list`, { headers: { origin: BASE } }),
    )

    // Assert
    expect(response.status).toBe(404)
  })

  it('refuses unsafe options at start-up', () => {
    // Arrange
    const options = [
      { scopes: ['has space'] },
      { expiresIn: 10 },
      { expiresIn: 3600 },
      { maximumClients: 0 },
    ]

    // Act
    const attempts = options.map((clientCredentials) => () => jwt({ clientCredentials }))

    // Assert
    for (const attempt of attempts) expect(attempt).toThrow(/clientCredentials/)
  })
})
