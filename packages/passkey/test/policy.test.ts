import type { VerifiedRegistrationResponse } from '@simplewebauthn/server'
import { isoBase64URL, isoCBOR } from '@simplewebauthn/server/helpers'
import { describe, expect, it } from 'vitest'
import { type AttestationDetails, type PasskeyOptions, passkey } from '../src'
import { checkAttestation } from '../src/attestation'
import { resolvePasskey } from '../src/service'
import { softAuthenticator } from './fixtures/authenticator'
import { BASE, Browser, pluginAuth, signedUp } from './fixtures/harness'
import { createTestCa } from './fixtures/x509'

const YUBIKEY = 'cb69481e-8ff7-4039-93ec-0a2729a154a8'
type Info = NonNullable<VerifiedRegistrationResponse['registrationInfo']>

/** What the WebAuthn library reports for a registration it accepted. */
const info = (fmt: string, aaguid: string, chain: Uint8Array[]): Info => {
  const attStmt = new Map(chain.length > 0 ? [['x5c', chain]] : [])
  const object = new Map<string, unknown>([
    ['fmt', fmt],
    ['attStmt', attStmt],
  ])
  const attestationObject = isoCBOR.encode(object as never)
  return { fmt, aaguid, attestationObject, credentialDeviceType: 'singleDevice' } as unknown as Info
}

async function register(options: PasskeyOptions, query = '', answer = {}, automatic?: boolean) {
  const { auth } = pluginAuth([passkey(options)], { rateLimit: { enabled: false } })
  const ada = await signedUp(auth)
  const key = await softAuthenticator(BASE, 'app.test')
  const asked = await ada.json<never>(`/passkey/generate-register-options${query}`)
  const added = await ada.json<{ code?: string; id: string }>('/passkey/verify-registration', {
    body: { response: key.create(asked.data, answer), ...(automatic ? { automatic } : {}) },
  })
  return { auth, ada, key, added }
}

describe('attestation policy', () => {
  it('refuses an authenticator that does not prove its model', async () => {
    // Act
    const { added } = await register({ attestation: 'direct', allowedAaguids: [YUBIKEY] })

    // Assert
    expect(added.status).toBe(403)
    expect(added.data.code).toBe('PASSKEY_NOT_ALLOWED')
  })

  it('needs a certificate, a known root and an allowed model', async () => {
    // Arrange
    const ca = await createTestCa('Yubico Test Root')
    const leaf = await ca.signLeaf({ aaguid: YUBIKEY })
    const noRoots = resolvePasskey({
      attestation: 'direct',
      allowedAaguids: [YUBIKEY.toUpperCase()],
    })
    const settings = resolvePasskey({
      attestation: 'direct',
      allowedAaguids: [YUBIKEY.toUpperCase()],
      attestationRoots: { packed: [ca.pem] },
    })
    const check = (cfg: ReturnType<typeof resolvePasskey>, given: Info) =>
      checkAttestation(cfg, given).then(
        () => 'ok',
        () => 'no',
      )

    // Act
    const beforeRoots = await check(noRoots, info('packed', YUBIKEY, [leaf]))
    const good = await check(settings, info('packed', YUBIKEY, [leaf]))
    const selfSigned = await check(settings, info('packed', YUBIKEY, []))
    const otherModel = await check(
      settings,
      info('packed', '00000000-0000-0000-0000-000000000000', [leaf]),
    )
    const noRoot = await check(settings, info('tpm', YUBIKEY, [leaf]))

    // Assert
    expect([beforeRoots, good, selfSigned, otherModel, noRoot]).toEqual([
      'no',
      'ok',
      'no',
      'no',
      'no',
    ])
  })

  it('lets the app decide, and stores the format', async () => {
    // Arrange
    const seen: AttestationDetails[] = []
    const verifyAttestation = (details: AttestationDetails) => {
      seen.push(details)
      return seen.length > 1
    }
    const options = { attestation: 'direct', verifyAttestation } as const

    // Act
    const refused = await register(options)
    const accepted = await register(options)
    const [row] = await (await accepted.auth.$context).store.findMany('passkey')

    // Assert
    expect(refused.added.data.code).toBe('PASSKEY_NOT_ALLOWED')
    expect(seen[0]).toMatchObject({ format: 'none', trusted: false, userVerified: true })
    expect(accepted.added.status).toBe(200)
    expect(row?.attestationFormat).toBe('none')
  })

  it('refuses a policy without attestation, and bad related origins', () => {
    // Act and Assert
    expect(() => passkey({ allowedAaguids: [YUBIKEY] })).toThrow('attestation')
    expect(() => passkey({ relatedOrigins: ['http://example.com'] })).toThrow('relatedOrigins')
  })
})

describe('automatic passkeys', () => {
  it('are accepted without a touch only when they were asked for that way', async () => {
    // Arrange
    const untouched = { userPresent: false, userVerified: false }

    // Act
    const automatic = await register({}, '?automatic=true', untouched, true)
    const pretend = await register({}, '', untouched)
    const mixed = await register({}, '', untouched, true)

    // Assert
    expect(automatic.added.status).toBe(200)
    expect(pretend.added.data.code).toBe('PASSKEY_VERIFICATION_FAILED')
    expect(mixed.added.data.code).toBe('PASSKEY_CHALLENGE_EXPIRED')
  })
})

describe('what browsers are told', () => {
  it('lists the credential ids and the user handle to the user only', async () => {
    // Arrange
    const { auth, ada, key, added } = await register({ rpID: 'app.test' })
    const { data: session } = await ada.json<{ user: { id: string } }>('/get-session')

    // Act
    const mine = await ada.json('/passkey/signal-data')
    const stranger = await new Browser(auth).call('/passkey/signal-data')

    // Assert
    expect(mine.data).toEqual({
      rpId: 'app.test',
      userId: isoBase64URL.fromUTF8String(session.user.id),
      userName: 'ada@example.com',
      displayName: expect.any(String) as string,
      passkeys: [{ id: added.data.id, credentialId: key.id }],
    })
    expect(stranger.status).toBe(401)
  })

  it('accepts related origins and lists them for the well-known file', async () => {
    // Arrange
    const other = 'https://example.co.uk'
    const { auth } = pluginAuth([passkey({ relatedOrigins: [other] })], {
      rateLimit: { enabled: false },
    })
    const ada = await signedUp(auth)
    const key = await softAuthenticator(other, 'app.test')
    const asked = await ada.json<never>('/passkey/generate-register-options')

    // Act
    const added = await ada.call('/passkey/verify-registration', {
      body: { response: key.create(asked.data) },
    })
    const listed = await new Browser(auth).json('/passkey/related-origins')

    // Assert
    expect(added.status).toBe(200)
    expect(listed.data).toEqual({ origins: [BASE, other] })
  })
})
