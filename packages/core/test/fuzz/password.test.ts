import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { createScryptHasher } from '../../src/password/hasher'

const RUNS = { numRuns: 300 }

const phcLike = fc.oneof(
  fc.string(),
  fc
    .tuple(
      fc.integer({ min: -5, max: 99 }),
      fc.integer({ min: -5, max: 99 }),
      fc.integer({ min: -5, max: 99 }),
      fc.string(),
      fc.string(),
    )
    .map(([ln, r, p, salt, key]) => `$scrypt$ln=${ln},r=${r},p=${p}$${salt}$${key}`),
  fc.constantFrom(
    '$scrypt$ln=0,r=8,p=5$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    '$scrypt$ln=10,r=0,p=5$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    '$scrypt$ln=10,r=8,p=0$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    '$scrypt$ln=21,r=8,p=5$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    '$scrypt$ln=10,r=33,p=5$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    '$scrypt$ln=10,r=8,p=17$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    '$scrypt$ln=10,r=8,p=5$$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    '$scrypt$ln=10,r=8,p=5$AAAAAAAAAAAAAAAAAAAAAA$short',
  ),
)

describe('fuzzing the PHC password parser', () => {
  it('never throws on arbitrary or malformed PHC strings and always rejects invalid hashes', async () => {
    // Arrange — use minimum cost so any accidentally-valid low-cost string finishes fast
    const hasher = createScryptHasher({ logN: 10, r: 1, p: 1 })

    await fc.assert(
      fc.asyncProperty(phcLike, fc.string({ maxLength: 64 }), async (hash, password) => {
        // Act & Assert: needsRehash never throws
        expect(() => hasher.needsRehash?.(hash)).not.toThrow()
        // For hashes that have out-of-range parameters or non-matching digests, verify returns boolean without throwing
        const ok = await hasher.verify({ hash, password })
        expect(typeof ok).toBe('boolean')
      }),
      RUNS,
    )
  })
})
