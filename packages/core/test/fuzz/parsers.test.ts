import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { parseCookies, serializeCookie } from '../../src/cookies/cookie-header'
import { signValue, verifySignedValue } from '../../src/cookies/signing'
import { timingSafeEqual } from '../../src/crypto/constant-time'
import { base64UrlToBytes, bytesToBase64Url } from '../../src/crypto/encoding'
import { AuthwardError } from '../../src/domain/errors'
import { checkCallbackURL, type UrlContext, withQuery } from '../../src/http/callback-url'
import { parseBody } from '../../src/http/request'

const BASE = 'https://app.test'
const TRUSTED = 'https://admin.app.test'
const RUNS = { numRuns: 400 }

const urlContext = {
  context: { baseURL: BASE, trustedOrigins: [TRUSTED] },
  request: undefined,
} as unknown as UrlContext

/** Strings shaped like the tricks used to get an open redirect past a check. */
const redirectLike = fc.oneof(
  fc.webUrl(),
  fc.string(),
  fc.string().map((rest) => `/${rest}`),
  fc.string().map((rest) => `//${rest}`),
  fc.string().map((rest) => `/\\${rest}`),
  fc.string().map((rest) => `\\${rest}`),
  fc
    .constantFrom('javascript:', 'data:', 'vbscript:', 'https:', 'http:')
    .chain((scheme) => fc.string().map((rest) => `${scheme}${rest}`)),
  fc
    .constantFrom('\t', '\n', '\r', ' ', '\u0000', '%09', '%2f', '%5c')
    .map((odd) => `/${odd}/evil.test`),
)

async function hmacKey(): Promise<CryptoKey> {
  const raw = crypto.getRandomValues(new Uint8Array(32))
  return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ])
}

describe('fuzzing the parsers that read attacker input', () => {
  it('never accepts a callback URL that leaves the app or its trusted origins', () => {
    fc.assert(
      fc.property(redirectLike, (input) => {
        // Arrange
        let accepted: string | undefined
        try {
          // Act
          accepted = checkCallbackURL(urlContext, input)
        } catch (error) {
          expect(error).toBeInstanceOf(AuthwardError)
          return
        }

        // Assert
        if (accepted === undefined) return
        const origin = new URL(accepted, BASE).origin
        expect([BASE, TRUSTED]).toContain(origin)
        expect(new URL(withQuery(accepted, { error: 'x' }), BASE).origin).toBe(origin)
      }),
      RUNS,
    )
  })

  it('reads any Cookie header without throwing, and gets back what it wrote', () => {
    fc.assert(
      fc.property(
        fc.string(),
        fc.stringMatching(/^[A-Za-z0-9_.-]{1,24}$/),
        fc.string(),
        (noise, name, value) => {
          // Arrange
          const written = serializeCookie(name, value).split(';')[0] ?? ''

          // Act
          const fromNoise = () => parseCookies(noise)
          const parsed = parseCookies(`${written}; ${noise}`)

          // Assert
          expect(fromNoise).not.toThrow()
          expect(parsed.get(name)).toBe(value)
        },
      ),
      RUNS,
    )
  })

  it('never verifies a signed value that was changed by even one character', async () => {
    // Arrange
    const key = await hmacKey()

    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1 }),
        fc.nat(),
        fc.integer({ min: 1, max: 0xffff }),
        async (value, at, shift) => {
          // Act
          const signed = await signValue(value, key)
          const index = at % signed.length
          const changed = String.fromCharCode((signed.charCodeAt(index) + shift) % 0x10000)
          const tampered = signed.slice(0, index) + changed + signed.slice(index + 1)

          // Assert
          expect(await verifySignedValue(signed, key)).toBe(value)
          expect(await verifySignedValue(tampered, key)).toBeNull()
        },
      ),
      { numRuns: 200 },
    )
  }, 30_000)

  it('never verifies a made-up value', async () => {
    // Arrange
    const key = await hmacKey()

    await fc.assert(
      fc.asyncProperty(fc.string(), async (made) => {
        // Act
        const result = await verifySignedValue(made, key)

        // Assert
        expect(result).toBeNull()
      }),
      RUNS,
    )
  })

  it('decodes base64url without throwing and has one text for each byte string', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 96 }), fc.string(), (bytes, noise) => {
        // Act
        const text = bytesToBase64Url(bytes)
        const back = base64UrlToBytes(text)
        const fromNoise = () => base64UrlToBytes(noise)

        // Assert
        expect(back).toEqual(bytes)
        expect(fromNoise).not.toThrow()
      }),
      RUNS,
    )
  })

  it('compares bytes exactly like a plain comparison would', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 64 }), fc.uint8Array({ maxLength: 64 }), (a, b) => {
        // Act
        const same = timingSafeEqual(a, b)

        // Assert
        expect(same).toBe(a.length === b.length && a.every((byte, i) => byte === b[i]))
        expect(timingSafeEqual(a, a.slice())).toBe(true)
      }),
      RUNS,
    )
  })

  it('reads any body as data or a clean 4xx error, and never changes Object.prototype', async () => {
    // Arrange
    const types = fc.constantFrom(
      'application/json',
      'application/x-www-form-urlencoded',
      'text/plain',
      'application/merge-patch+json',
      '',
    )
    const bodies = fc.oneof(
      fc.string(),
      fc.json(),
      fc.constant('{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}'),
      fc.constant('__proto__[polluted]=true&constructor[prototype][polluted]=true'),
    )

    await fc.assert(
      fc.asyncProperty(types, bodies, async (type, body) => {
        // Arrange
        const request = new Request(BASE, {
          method: 'POST',
          headers: type ? { 'content-type': type } : {},
          body,
        })

        // Act
        try {
          await parseBody(request, 64 * 1024)
        } catch (error) {
          // Assert
          expect(error).toBeInstanceOf(AuthwardError)
          expect((error as AuthwardError).status).toBeLessThan(500)
        }
        expect(({} as Record<string, unknown>).polluted).toBeUndefined()
      }),
      RUNS,
    )
  })
})
