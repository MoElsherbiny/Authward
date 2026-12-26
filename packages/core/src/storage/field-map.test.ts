import { describe, expect, it } from 'vitest'
import { createFieldMap } from './field-map'

const map = createFieldMap({
  modelName: 'users',
  fields: {
    emailVerified: { type: 'boolean', fieldName: 'email_verified' },
    plan: { type: 'string', defaultValue: 'free' },
    code: { type: 'string', defaultValue: () => 'made' },
    name: { type: 'string', fieldName: 'name' },
  },
})

describe('createFieldMap', () => {
  it('renames fields to columns and back', () => {
    const columns = map.toColumns({ id: '1', emailVerified: true })

    expect(columns).toEqual({ id: '1', email_verified: true })
    expect(map.toFields(columns)).toEqual({ id: '1', emailVerified: true })
  })

  it('renames where clauses and sort fields', () => {
    expect(map.where([{ field: 'emailVerified', value: true }])).toEqual([
      { field: 'email_verified', value: true },
    ])
    expect(map.sortBy({ field: 'emailVerified', direction: 'asc' }).field).toBe('email_verified')
  })

  it('fills defaults only for missing values', () => {
    expect(map.withDefaults({ plan: 'pro' })).toEqual({ plan: 'pro', code: 'made' })
  })

  it('returns rows as they are when nothing is renamed', () => {
    const plain = createFieldMap({ modelName: 'x', fields: { a: { type: 'string' } } })
    const row = { a: 1 }

    expect(plain.toColumns(row)).toBe(row)
    expect(plain.toFields(row)).toBe(row)
    expect(plain.withDefaults(row)).toBe(row)
    expect(plain.sortBy({ field: 'a', direction: 'desc' })).toEqual({
      field: 'a',
      direction: 'desc',
    })
    expect(plain.where([{ field: 'a', value: 1 }])).toEqual([{ field: 'a', value: 1 }])
  })
})
