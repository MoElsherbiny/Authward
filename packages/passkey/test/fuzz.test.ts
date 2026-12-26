import { AuthwardError } from '@authward/core'
import { isoBase64URL } from '@simplewebauthn/server/helpers'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { passkey } from '../src'
import type { Passkey } from '../src/types'
import { softAuthenticator } from './fixtures/authenticator'
import { BASE, Browser, pluginAuth, signedUp } from './fixtures/harness'

const off = { rateLimit: { enabled: false } }

/** Craft CBOR byte sequences that stress decoders: huge lengths, nesting, truncation, maps. */
const nastyCborBytes = fc.oneof(
  fc.uint8Array({ maxLength: 512 }),
  fc.constantFrom(
    new Uint8Array([]),
    new Uint8Array([0xff]),
    new Uint8Array([0xbf]), // indefinite-length map without break
    new Uint8Array([0x9f]), // indefinite-length array without break
    new Uint8Array([0x9b, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]), // 2^64-1 array
    new Uint8Array([0x5b, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]), // 2^64-1 bytes
    new Uint8Array([0x7b, 0x7f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]), // huge text string
    new Uint8Array(64).fill(0x81), // deeply nested arrays
    new Uint8Array([0xa3, 0x63, 0x66, 0x6d, 0x74, 0x64, 0x6e, 0x6f, 0x6e, 0x65]), // truncated map
  ),
)

const b64OrNoise = fc.oneof(
  nastyCborBytes.map((bytes) => isoBase64URL.fromBuffer(new Uint8Array(bytes))),
  fc.string({ maxLength: 256 }),
  fc.constantFrom('', '===', 'e30', 'not-base64!!!', '\u0000\u0001'),
)

const arbitraryId = fc.oneof(
  fc.string({ maxLength: 128 }),
  fc.constantFrom('', 'a'.repeat(2048), '__proto__', 'constructor'),
  fc.integer(),
  fc.constant(null),
  fc.dictionary(fc.string({ maxLength: 16 }), fc.jsonValue(), { maxKeys: 3 }),
)

describe('fuzzing passkey CBOR and WebAuthn payload parsing', () => {
  it('rejects arbitrary registration CBOR and attestation payloads cleanly without 5xx or hangs', async () => {
    // Arrange
    const { auth } = pluginAuth([passkey()], off)
    const ada = await signedUp(auth)

    await fc.assert(
      fc.asyncProperty(
        b64OrNoise,
        b64OrNoise,
        arbitraryId,
        fc.option(fc.array(fc.string({ maxLength: 32 }), { maxLength: 4 }), { nil: undefined }),
        async (attestationObject, clientDataJSON, id, transports) => {
          await ada.call('/passkey/generate-register-options')
          const payload = {
            response: {
              id,
              rawId: id,
              type: 'public-key',
              clientExtensionResults: JSON.parse('{"__proto__":{"polluted":true}}') as Record<
                string,
                unknown
              >,
              response: {
                attestationObject,
                clientDataJSON,
                ...(transports ? { transports } : {}),
              },
            },
          }

          // Act: direct API call must always reject with AuthwardError (4xx)
          const headers = new Headers({
            origin: BASE,
            cookie: [...ada.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
          })
          try {
            await auth.api.verifyPasskeyRegistration({ body: payload as never, headers })
            expect.unreachable('malformed registration payload must never succeed')
          } catch (error) {
            expect(error).toBeInstanceOf(AuthwardError)
            expect((error as AuthwardError).status).toBeGreaterThanOrEqual(400)
            expect((error as AuthwardError).status).toBeLessThan(500)
          }
          expect(({} as Record<string, unknown>).polluted).toBeUndefined()
        },
      ),
      { numRuns: 100 },
    )

    const list = await ada.json<Passkey[]>('/passkey/list-user-passkeys')
    expect(list.data).toEqual([])
  }, 15_000)

  it('rejects malformed assertion payloads with AuthwardError (never uncaught crashes)', async () => {
    // Arrange
    const { auth } = pluginAuth([passkey()], off)
    const ada = await signedUp(auth)
    const key = await softAuthenticator(BASE, 'app.test')
    const regOpts = await ada.json<never>('/passkey/generate-register-options')
    const added = await ada.json<Passkey>('/passkey/verify-registration', {
      body: { response: key.create(regOpts.data) },
    })
    expect(added.status).toBe(200)

    await fc.assert(
      fc.asyncProperty(
        fc.boolean(),
        arbitraryId,
        b64OrNoise,
        b64OrNoise,
        b64OrNoise,
        fc.option(b64OrNoise, { nil: undefined }),
        async (useRealId, randomId, clientDataJSON, authenticatorData, signature, userHandle) => {
          const browser = new Browser(auth)
          await browser.call('/passkey/generate-authenticate-options')
          const id = useRealId ? key.id : randomId
          const payload = {
            response: {
              id,
              rawId: id,
              type: 'public-key',
              clientExtensionResults: {},
              response: {
                clientDataJSON,
                authenticatorData,
                signature,
                ...(userHandle === undefined ? {} : { userHandle }),
              },
            },
          }

          // Act: direct API call must always reject with AuthwardError (4xx)
          const headers = new Headers({
            origin: BASE,
            cookie: [...browser.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
          })
          try {
            await auth.api.signInPasskey({
              body: payload as never,
              headers,
            })
            expect.unreachable('malformed assertion payload must never succeed')
          } catch (error) {
            expect(error).toBeInstanceOf(AuthwardError)
            expect((error as AuthwardError).status).toBeGreaterThanOrEqual(400)
            expect((error as AuthwardError).status).toBeLessThan(500)
          }
          expect(({} as Record<string, unknown>).polluted).toBeUndefined()
        },
      ),
      { numRuns: 100 },
    )
  }, 15_000)
})
