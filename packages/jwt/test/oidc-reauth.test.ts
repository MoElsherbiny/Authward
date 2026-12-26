import { afterEach, describe, expect, it, vi } from 'vitest'
import { BASE } from './fixtures/harness'
import {
  type Auth,
  addClient,
  authorize,
  call,
  codeFor,
  later,
  params,
  payloadOf,
  provider,
  signedInTokens,
} from './fixtures/oidc'

afterEach(() => vi.useRealTimers())

async function setup() {
  vi.useFakeTimers({ toFake: ['Date'] })
  const { auth, cookie } = await provider()
  const { client } = await addClient(auth, 'confidential', { skipConsent: true })
  return { auth, cookie, client }
}

async function signInAgain(auth: Auth): Promise<string> {
  const response = await call(auth, '/sign-in/email', {
    json: { email: 'ada@example.com', password: 'correct horse battery' },
  })
  const cookies = response.headers.getSetCookie()
  return cookies.map((header) => header.slice(0, header.indexOf(';'))).join('; ')
}

/** Follows the link the sign-in page sends the user back to. */
async function goBack(auth: Auth, loginLocation: string, cookie: string) {
  const back = new URL(loginLocation, BASE).searchParams.get('callbackURL') ?? ''
  const response = await call(auth, back.slice(`${BASE}/api/auth`.length), { cookie })
  return new URL(response.headers.get('location') ?? '', BASE)
}

describe('oidc provider: asking for a new sign-in', () => {
  it.each([
    ['prompt=login', { prompt: 'login' }],
    ['prompt=select_account', { prompt: 'select_account' }],
    ['max_age', { max_age: '300' }],
    ['max_age=0', { max_age: '0' }],
  ])('%s takes only a session that is newer than the request', async (_, extra) => {
    // Arrange
    const { auth, cookie, client } = await setup()
    later(1000)

    // Act
    const { location } = await authorize(auth, await params(client.clientId, extra), cookie)
    later(5)
    const skipped = await goBack(auth, location, cookie)
    const fresh = await goBack(auth, location, await signInAgain(auth))

    // Assert
    const login = new URL(location, BASE)
    expect(login.pathname).toBe('/sign-in')
    expect(login.searchParams.get('prompt')).toBe('login')
    expect(skipped.searchParams.get('error')).toBe('login_required')
    expect(fresh.searchParams.get('code')).toBeTruthy()
  })

  it('does not take the note of one request for another', async () => {
    // Arrange
    const { auth, cookie, client } = await setup()
    const first = await authorize(auth, await params(client.clientId, { prompt: 'login' }), cookie)
    later(60)
    const signedIn = await signInAgain(auth)
    const link = new URL(new URL(first.location, BASE).searchParams.get('callbackURL') ?? '')
    link.searchParams.set('code_challenge', 'x'.repeat(43))

    // Act
    const response = await call(auth, link.href.slice(`${BASE}/api/auth`.length), {
      cookie: signedIn,
    })

    // Assert
    expect(response.headers.get('location')).toMatch(/^\/sign-in/)
  })

  it('answers prompt=none with login_required when the session is older than max_age', async () => {
    // Arrange
    const { auth, cookie, client } = await setup()
    later(1000)

    // Act
    const query = await params(client.clientId, { prompt: 'none', max_age: '300' })
    const old = await authorize(auth, query, cookie)
    const fine = await authorize(auth, { ...query, max_age: '5000' }, cookie)

    // Assert
    expect(new URL(old.location).searchParams.get('error')).toBe('login_required')
    expect(new URL(fine.location).searchParams.get('code')).toBeTruthy()
  })

  it('answers prompt=none with login_required when id_token_hint is of another user', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, tokens } = await signedInTokens(auth, cookie)
    const signUp = await call(auth, '/sign-up/email', {
      json: { name: 'Eve', email: 'eve@example.com', password: 'correct horse battery' },
    })
    const eve = signUp.headers.getSetCookie().map((h) => h.slice(0, h.indexOf(';')))
    const hint = { prompt: 'none', id_token_hint: tokens.id_token ?? '' }
    const query = await params(client.clientId, hint)

    // Act
    const other = await authorize(auth, query, eve.join('; '))
    const same = await authorize(auth, query, cookie)

    // Assert
    expect(new URL(other.location).searchParams.get('error')).toBe('login_required')
    expect(new URL(same.location).searchParams.get('code')).toBeTruthy()
  })

  it('says how the user signed in, and since when', async () => {
    // Arrange
    const { auth } = await provider()
    const cookie = await signInAgain(auth)

    // Act
    const { tokens } = await signedInTokens(auth, cookie)

    // Assert
    const id = payloadOf(tokens.id_token ?? '')
    expect(id).toMatchObject({ acr: 'urn:authward:acr:single', amr: ['pwd'] })
    expect(id.sid).toEqual(expect.any(String))
    expect(payloadOf(tokens.access_token)).toMatchObject({
      acr: 'urn:authward:acr:single',
      auth_time: id.auth_time,
    })
  })
})

describe('oidc provider: requests that go wrong', () => {
  it('tells the developer why, and which parameter is bad', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client } = await addClient(auth)

    // Act
    const noPkce = await authorize(
      auth,
      await params(client.clientId, { code_challenge: '' }),
      cookie,
    )
    const query = new URLSearchParams(await params(client.clientId))
    query.append('nonce', 'twice')
    const repeated = await call(auth, `/oidc/authorize?${query}`, { cookie })

    // Assert
    const why = (location: string | null) =>
      new URL(location ?? '').searchParams.get('error_description')
    expect(why(noPkce.location)).toMatch(/PKCE/)
    expect(why(repeated.headers.get('location'))).toMatch(/^nonce/)
  })

  it('takes a posted request from another site by sending the browser on', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client } = await addClient(auth)
    const form = await params(client.clientId)

    // Act
    const posted = await call(auth, '/oidc/authorize', {
      form,
      headers: { origin: 'https://client.test' },
    })

    // Assert
    expect(posted.status).toBe(303)
    const next = new URL(posted.headers.get('location') ?? '')
    expect(Object.fromEntries(next.searchParams)).toEqual(form)
    expect(await codeFor(auth, cookie, Object.fromEntries(next.searchParams))).not.toBe('')
  })
})
