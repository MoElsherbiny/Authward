import { describe, expect, it } from 'vitest'
import { createAuth } from '../src/create-auth'
import { seal, unseal } from '../src/crypto/sealed'
import { BASE, request, signUp, testHasher } from './fixtures/email-auth'
import { fakeAdapter, TEST_SECRET } from './fixtures/fake-adapter'

const NEW_SECRET = 'Zq8Wn3Lp6Rt1Vy4Bx7Cm2Dk5Fh9Gj0Hs3Ka8'

function authWith(adapter: ReturnType<typeof fakeAdapter>, secret: string, previous?: string[]) {
  return createAuth({
    secret,
    ...(previous ? { previousSecrets: previous } : {}),
    database: adapter,
    baseURL: BASE,
    emailAndPassword: { enabled: true, password: testHasher },
  })
}

describe('secret rotation', () => {
  it('keeps people signed in when the old secret is listed as previous', async () => {
    // Arrange
    const adapter = fakeAdapter()
    const { cookie } = await signUp(authWith(adapter, TEST_SECRET))
    const rotated = authWith(adapter, NEW_SECRET, [TEST_SECRET])

    // Act
    const me = await (await rotated.handler(request('/get-session', { cookie }))).json()

    // Assert
    expect(me?.user?.email).toBe('ada@example.com')
  })

  it('signs everyone out when the old secret is dropped', async () => {
    // Arrange
    const adapter = fakeAdapter()
    const { cookie } = await signUp(authWith(adapter, TEST_SECRET))
    const rotated = authWith(adapter, NEW_SECRET)

    // Act
    const me = await (await rotated.handler(request('/get-session', { cookie }))).json()

    // Assert
    expect(me).toBeNull()
  })

  it('decrypts values sealed with a previous secret and seals new ones with the current', async () => {
    // Arrange
    const adapter = fakeAdapter()
    const before = await authWith(adapter, TEST_SECRET).$context
    const after = await authWith(adapter, NEW_SECRET, [TEST_SECRET]).$context
    const old = await seal(before, 'totp', 'JBSWY3DPEHPK3PXP')

    // Act
    const opened = await unseal(after, 'totp', old)
    const fresh = await seal(after, 'totp', 'JBSWY3DPEHPK3PXP')

    // Assert
    expect(opened).toBe('JBSWY3DPEHPK3PXP')
    expect(await unseal(before, 'totp', fresh)).toBeNull()
  })

  it('checks every previous secret like the current one', () => {
    // Act
    const run = () => authWith(fakeAdapter(), NEW_SECRET, ['too-short'])

    // Assert
    expect(run).toThrow(/previousSecrets\[0\]/)
  })
})
