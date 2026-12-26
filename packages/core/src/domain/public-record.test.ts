import { describe, expect, it } from 'vitest'
import { reviveDates, toPublicRecord } from './public-record'
import { coreSchema } from './schema'

const session = coreSchema.session
if (!session) throw new Error('session model missing')

describe('toPublicRecord', () => {
  it('removes hidden fields such as the token hash', () => {
    // Act
    const result = toPublicRecord(session, { id: 's1', tokenHash: 'secret', userId: 'u1' })

    // Assert
    expect(result).toEqual({ id: 's1', userId: 'u1' })
  })
})

describe('reviveDates', () => {
  it('turns date strings back into dates and leaves other fields alone', () => {
    // Arrange
    const iso = '2026-01-01T00:00:00.000Z'

    // Act
    const result = reviveDates(session, {
      id: 's1',
      expiresAt: iso,
      createdAt: iso,
      ipAddress: null,
    })

    // Assert
    expect(result.expiresAt).toEqual(new Date(iso))
    expect(result.createdAt).toEqual(new Date(iso))
    expect(result.ipAddress).toBeNull()
    expect(result.id).toBe('s1')
  })
})
