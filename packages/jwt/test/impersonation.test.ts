import type { AuthPlugin } from '@authward/core'
import { decodeJwt } from 'jose'
import { describe, expect, it } from 'vitest'
import { get, jwtAuth, signedUp, tokenFor } from './fixtures/harness'

/** The table the admin plugin keeps for sessions an admin started as another user. */
const impersonationTable: AuthPlugin = {
  id: 'impersonation-table',
  schema: {
    impersonation: {
      modelName: 'impersonation',
      fields: {
        sessionId: { type: 'string', unique: true },
        adminId: { type: 'string' },
        expiresAt: { type: 'date' },
      },
    },
  },
}

async function impersonated(expiresIn: number) {
  const { auth } = jwtAuth({}, { plugins: [impersonationTable] })
  const cookie = await signedUp(auth)
  const session = (await (await get(auth, '/get-session', cookie)).json()) as {
    session: { id: string }
  }
  const context = await auth.$context
  await context.store.create('impersonation', {
    sessionId: session.session.id,
    adminId: 'admin-1',
    expiresAt: new Date(Date.now() + expiresIn),
  })
  return { auth, cookie }
}

describe('jwt during impersonation', () => {
  it('names the admin in an act claim', async () => {
    // Arrange
    const { auth, cookie } = await impersonated(60_000)

    // Act
    const claims = decodeJwt(await tokenFor(auth, cookie))

    // Assert
    expect(claims.act).toEqual({ sub: 'admin-1' })
  })

  it('leaves act out once the impersonation has ended', async () => {
    // Arrange
    const { auth, cookie } = await impersonated(-1_000)

    // Act
    const claims = decodeJwt(await tokenFor(auth, cookie))

    // Assert
    expect(claims.act).toBeUndefined()
  })
})
