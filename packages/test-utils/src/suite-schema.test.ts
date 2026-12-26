import { describe, expect, it } from 'vitest'
import { ITEM, item, suiteSetup, suiteTables } from './suite-schema'

describe('suite schema', () => {
  it('holds the four core tables and the suite item table', () => {
    // Act
    const names = suiteTables.map((table) => table.name)

    // Assert
    expect(names).toEqual(['user', 'session', 'account', 'verification', ITEM])
  })

  it('renames columns and references user from the suite item', () => {
    // Arrange
    const table = suiteTables.find((candidate) => candidate.name === ITEM)

    // Act
    const owner = table?.columns.find((column) => column.field === 'ownerId')

    // Assert
    expect(owner?.name).toBe('owner_id')
    expect(owner?.references).toMatchObject({ table: 'user', onDelete: 'cascade' })
  })

  it('passes the id kind through the setup', () => {
    // Act
    const setup = suiteSetup('serial')

    // Assert
    expect(setup).toEqual({ tables: suiteTables, ids: 'serial' })
  })

  it('makes rows with a fresh unique code and applies overrides', () => {
    // Act
    const first = item()
    const second = item({ label: 'custom' })

    // Assert
    expect(first.code).not.toBe(second.code)
    expect(second.label).toBe('custom')
  })
})
