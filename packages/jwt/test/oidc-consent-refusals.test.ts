import type { AuthPlugin } from '@authward/core'
import { describe, expect, it } from 'vitest'
import type { OidcProviderOptions } from '../src/oidc/types'
import { BASE, get, jwtAuth, signedUp } from './fixtures/harness'
import { addClient, authorize, call, params, provider, signedInTokens } from './fixtures/oidc'

/** The columns and the table the admin plugin adds. */
const adminTables: AuthPlugin = {
  id: 'admin-tables',
  schema: {
    user: {
      modelName: 'user',
      fields: {
        banned: { type: 'boolean', required: false },
        banExpires: { type: 'date', required: false },
      },
    },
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

async function adminSetup() {
  const { auth } = jwtAuth(
    {
      issuer: `${BASE}/api/auth`,
      oidcProvider: { loginPage: '/sign-in', consentPage: '/consent', scopes: ['notes:read'] },
    },
    { plugins: [adminTables] },
  )
  const cookie = await signedUp(auth)
  return { auth, cookie, context: await auth.$context }
}

/** A consent request that waits for Ada's answer. */
async function waiting(options: Partial<OidcProviderOptions> = {}) {
  const { auth, cookie } = await provider(options)
  const { client } = await addClient(auth)
  const { location } = await authorize(auth, await params(client.clientId), cookie)
  const consentRequest = new URL(location, BASE).searchParams.get('consent_request') ?? ''
  const accept = () =>
    call(auth, '/oidc/consent', { cookie, json: { consentRequest, accept: true } })
  return { auth, cookie, clientId: client.clientId, consentRequest, accept }
}

describe('oidc provider: a banned user', () => {
  it('gets nothing from a token during the ban, and is let in again after it', async () => {
    // Arrange
    const { auth, cookie, context } = await adminSetup()
    const { tokens } = await signedInTokens(auth, cookie)
    const status = async (fields: { banned: boolean; banExpires?: Date | null }) => {
      await context.store.updateMany('user', [], fields)
      const headers = { authorization: `Bearer ${tokens.access_token}` }
      return (await call(auth, '/oidc/userinfo', { headers })).status
    }

    // Act
    const statuses = [
      await status({ banned: false }),
      await status({ banned: true, banExpires: null }),
      await status({ banned: true, banExpires: new Date(Date.now() + 60_000) }),
      await status({ banned: true, banExpires: new Date(Date.now() - 1000) }),
    ]

    // Assert
    expect(statuses).toEqual([200, 401, 401, 200])
  })
})

describe('oidc provider: consent that no longer holds', () => {
  it('can not be read by an admin who acts as the user', async () => {
    // Arrange
    const { auth, cookie, context } = await adminSetup()
    const { client } = await addClient(auth)
    const { location } = await authorize(auth, await params(client.clientId), cookie)
    const { session } = (await (await get(auth, '/get-session', cookie)).json()) as {
      session: { id: string }
    }
    await context.store.create('impersonation', {
      sessionId: session.id,
      adminId: 'admin-1',
      expiresAt: new Date(Date.now() + 60_000),
    })

    // Act
    const info = await call(auth, `/oidc/consent${new URL(location, BASE).search}`, { cookie })

    // Assert
    expect(info.status).toBe(403)
  })

  it('refuses a request whose scopes the client lost while the user was reading', async () => {
    // Arrange
    const { auth, clientId, accept } = await waiting()

    // Act
    await auth.api.updateOidcClient({ body: { clientId, scopes: ['openid'] } })
    const answer = await accept()

    // Assert
    expect(answer.status).toBe(400)
    expect(await answer.json()).toMatchObject({ code: 'INVALID_TOKEN' })
  })

  it('takes one answer when the user clicks twice', async () => {
    // Arrange
    const { accept } = await waiting()

    // Act
    const answers = await Promise.all([accept(), accept()])

    // Assert
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 400])
  })

  it('sends access_denied back for a user the app stopped allowing', async () => {
    // Arrange
    let allowed = true
    const { accept } = await waiting({ authorize: () => allowed })
    allowed = false

    // Act
    const answer = (await (await accept()).json()) as { redirectTo: string }

    // Assert
    const back = new URL(answer.redirectTo).searchParams
    expect(back.get('error')).toBe('access_denied')
    expect(back.has('code')).toBe(false)
  })

  it('lists no apps before any consent, and has none to take back', async () => {
    // Arrange
    const { auth, cookie } = await provider()

    // Act
    const list = await call(auth, '/oidc/consents', { cookie })
    const revoke = await call(auth, '/oidc/consents/revoke', {
      cookie,
      json: { clientId: 'agoc_unknown' },
    })

    // Assert
    expect(await list.json()).toEqual({ consents: [] })
    expect(revoke.status).toBe(404)
  })
})
