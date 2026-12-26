import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { jwtAuth, part, tokenFor } from './fixtures/harness'

const segment = fc.oneof(
  fc.string(),
  fc.base64String(),
  fc.json().map((json) => part(JSON.parse(json))),
  fc.constantFrom('', '.', 'e30', 'eyJhbGciOiJub25lIn0'),
)

describe('fuzzing the JWT verifier', () => {
  it('refuses made-up tokens without throwing', async () => {
    // Arrange
    const { auth } = jwtAuth()
    await tokenFor(auth)

    await fc.assert(
      fc.asyncProperty(segment, segment, segment, async (header, payload, signature) => {
        // Act
        const { claims } = await auth.api.verifyJwt({
          body: { token: `${header}.${payload}.${signature}` },
        })

        // Assert
        expect(claims).toBeNull()
      }),
      { numRuns: 300 },
    )
  })

  it('refuses a real token with any one character changed', async () => {
    // Arrange
    const { auth } = jwtAuth()
    const token = await tokenFor(auth)
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.'

    await fc.assert(
      fc.asyncProperty(fc.nat(), fc.constantFrom(...alphabet), async (at, replacement) => {
        // Arrange
        const index = at % token.length
        fc.pre(token[index] !== replacement)
        const changed = token.slice(0, index) + replacement + token.slice(index + 1)

        // Act
        const { claims } = await auth.api.verifyJwt({ body: { token: changed } })

        // Assert
        expect(claims).toBeNull()
      }),
      { numRuns: 300 },
    )
  }, 30_000)
  it('refuses spare bits in the last character of every part', async () => {
    // Arrange
    const { auth } = jwtAuth()
    const token = await tokenFor(auth)
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    const ends = token.split('.').map((_, i, parts) => parts.slice(0, i + 1).join('.').length - 1)

    // Act
    const accepted: string[] = []
    for (const end of ends)
      for (const char of alphabet) {
        if (char === token[end]) continue
        const changed = token.slice(0, end) + char + token.slice(end + 1)
        const { claims } = await auth.api.verifyJwt({ body: { token: changed } })
        if (claims !== null) accepted.push(changed)
      }

    // Assert
    expect(accepted).toEqual([])
  })
})
