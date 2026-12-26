import { SignJWT } from 'jose'
import { describe, expect, it } from 'vitest'
import { BASE } from './fixtures/harness'
import { clientKey } from './fixtures/keys'
import { addClient, basic, call, provider, REDIRECT } from './fixtures/oidc'

const ISSUER = `${BASE}/api/auth`
const TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'

/** Introspection answers 401 to any client that fails to prove itself, and 200 otherwise. */
async function setup() {
  const { auth } = await provider()
  const { client, clientSecret } = await addClient(auth)
  const ask = async (form: Record<string, string>, headers: Record<string, string> = {}) =>
    (await call(auth, '/oidc/introspect', { form: { token: 'x', ...form }, headers })).status
  return { auth, id: client.clientId, secret: clientSecret ?? '', ask }
}

describe('oidc provider: how a client proves itself', () => {
  it('takes the secret in the header or the body, with or without the same client_id', async () => {
    // Arrange
    const { id, secret, ask } = await setup()

    // Act
    const statuses = [
      await ask({}, basic(id, secret)),
      await ask({ client_id: id }, basic(id, secret)),
      await ask({ client_id: id, client_secret: secret }),
    ]

    // Assert
    expect(statuses).toEqual([200, 200, 200])
  })

  it.each([
    ['another scheme', 'Bearer abc'],
    ['base64 that can not be read', 'Basic a'],
    ['no colon', `Basic ${btoa('no-colon')}`],
    ['no id', `Basic ${btoa(':secret')}`],
    ['no secret', `Basic ${btoa('agoc_x:')}`],
    ['an escape that is cut off', `Basic ${btoa('agoc_x:%E0%A4%A')}`],
  ])('refuses an Authorization header with %s', async (_, authorization) => {
    // Arrange
    const { ask } = await setup()

    // Act
    const status = await ask({}, { authorization })

    // Assert
    expect(status).toBe(401)
  })

  it('refuses two proofs at once, and a client_id that is not the one proved', async () => {
    // Arrange
    const { id, secret, ask } = await setup()

    // Act
    const statuses = [
      await ask({ client_id: id, client_secret: secret }, basic(id, secret)),
      await ask({ client_assertion_type: TYPE }, basic(id, secret)),
      await ask({ client_id: 'agoc_other' }, basic(id, secret)),
    ]

    // Assert
    expect(statuses).toEqual([401, 401, 401])
  })

  it('refuses a client that is a stranger, and one that says nothing', async () => {
    // Arrange
    const { ask } = await setup()

    // Act
    const statuses = [
      await ask({}),
      await ask({ client_id: 'agoc_unknown' }),
      await ask({ client_id: 'agoc_unknown', client_secret: 'x' }),
    ]

    // Assert
    expect(statuses).toEqual([401, 401, 401])
  })

  it('refuses assertions that are incomplete, unreadable or from a client without keys', async () => {
    // Arrange
    const { id, ask } = await setup()
    const key = await clientKey()
    const nameless = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .sign(new Uint8Array(32))
    const good = await key.assertion(id, ISSUER)

    // Act
    const statuses = [
      await ask({ client_assertion: good }),
      await ask({ client_assertion_type: TYPE }),
      await ask({ client_assertion: good, client_assertion_type: 'urn:other' }),
      await ask({ client_assertion: 'garbage', client_assertion_type: TYPE }),
      await ask({ client_assertion: nameless, client_assertion_type: TYPE }),
      await ask({ client_assertion: good, client_assertion_type: TYPE }),
    ]

    // Assert
    expect(statuses).toEqual([401, 401, 401, 401, 401, 401])
  })

  it('never lets a public client introspect', async () => {
    // Arrange
    const { auth, ask } = await setup()
    const { client } = await addClient(auth, 'public')

    // Act
    const status = await ask({ client_id: client.clientId })

    // Assert
    expect(status).toBe(401)
  })
})

describe('oidc provider: changing a client', () => {
  it('answers NOT_FOUND for a client that does not exist', async () => {
    // Arrange
    const { auth } = await setup()
    const body = { clientId: 'agoc_unknown' }

    // Act
    const attempts = [
      auth.api.updateOidcClient({ body }),
      auth.api.rotateOidcClientSecret({ body }),
      auth.api.deleteOidcClient({ body }),
    ]

    // Assert
    for (const attempt of attempts)
      await expect(attempt).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('swaps the keys of a client made with keys, and gives none to one with a secret', async () => {
    // Arrange
    const { auth, id, ask } = await setup()
    const old = await clientKey()
    const next = await clientKey()
    const { client } = await auth.api.createOidcClient({
      body: {
        name: 'Bank',
        type: 'confidential',
        redirectURIs: [REDIRECT],
        scopes: ['openid'],
        jwks: old.jwks,
      },
    })
    const signedBy = async (key: typeof old) =>
      ask({
        client_assertion_type: TYPE,
        client_assertion: await key.assertion(client.clientId, ISSUER),
      })

    // Act
    await auth.api.updateOidcClient({ body: { clientId: client.clientId, jwks: next.jwks } })
    const statuses = [await signedBy(old), await signedBy(next)]
    const wrong = auth.api.updateOidcClient({ body: { clientId: id, jwks: next.jwks } })
    const noSecret = auth.api.rotateOidcClientSecret({ body: { clientId: client.clientId } })

    // Assert
    expect(statuses).toEqual([401, 200])
    await expect(wrong).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
    await expect(noSecret).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
  })

  it('turns a client off at once', async () => {
    // Arrange
    const { auth, id, secret, ask } = await setup()

    // Act
    const before = await ask({}, basic(id, secret))
    await auth.api.updateOidcClient({ body: { clientId: id, disabled: true } })

    // Assert
    expect(before).toBe(200)
    expect(await ask({}, basic(id, secret))).toBe(401)
  })
})
