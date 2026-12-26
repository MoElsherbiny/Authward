import type { AuthPlugin } from '@authward/core'
import { emitEvent } from '@authward/core'
import { describe, expect, it } from 'vitest'
import { BASE, jwtAuth, signedUp } from './fixtures/harness'
import { basic, call, signedInTokens } from './fixtures/oidc'

/** Stands in for the `scim` plugin: its table, and the check it answers for every session. */
const scimTable: AuthPlugin = {
  id: 'scim-table',
  signIn: {
    mayHoldSession: async (user, { context }) =>
      (await context.store.findOne('scimUser', [
        { field: 'userId', value: user.id },
        { field: 'active', value: false },
      ])) === null,
  },
  schema: {
    scimUser: {
      modelName: 'scimUser',
      fields: { userId: { type: 'string' }, active: { type: 'boolean' } },
    },
  },
}

async function setup() {
  const { auth } = jwtAuth(
    {
      issuer: `${BASE}/api/auth`,
      oidcProvider: { loginPage: '/sign-in', consentPage: '/consent', scopes: ['notes:read'] },
    },
    { plugins: [scimTable] },
  )
  const cookie = await signedUp(auth)
  const { client, secret, tokens } = await signedInTokens(auth, cookie)
  const context = await auth.$context
  const user = await context.store.findOne<{ id: string }>('user', [])
  const refresh = () =>
    call(auth, '/oidc/token', {
      form: { grant_type: 'refresh_token', refresh_token: tokens.refresh_token ?? '' },
      headers: basic(client.clientId, secret),
    })
  return { context, userId: user?.id ?? '', refresh }
}

describe('oidc provider: a user who lost access', () => {
  it.each(['password.reset', 'admin.user-banned', 'admin.sessions-revoked', 'scim.user-removed'])(
    'ends refresh tokens on %s',
    async (type) => {
      // Arrange
      const { context, userId, refresh } = await setup()

      // Act
      await emitEvent({ context }, { type, userId })

      // Assert
      expect((await refresh()).status).toBe(400)
    },
  )

  it('gives a user turned off by a directory no tokens, even if the event was missed', async () => {
    // Arrange
    const { context, userId, refresh } = await setup()

    // Act
    await context.store.create('scimUser', { userId, active: false })

    // Assert
    expect((await refresh()).status).toBe(400)
  })

  it('keeps refreshing for an active directory user', async () => {
    // Arrange
    const { context, userId, refresh } = await setup()

    // Act
    await context.store.create('scimUser', { userId, active: true })

    // Assert
    expect((await refresh()).status).toBe(200)
  })
})
