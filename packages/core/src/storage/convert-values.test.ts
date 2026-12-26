import { describe, expect, it } from 'vitest'
import type { TableDefinition } from '../domain/tables'
import { createValueConverter } from './convert-values'

const base = { required: false, unique: false, index: false, isId: false, primaryKey: false }
const table: TableDefinition = {
  model: 'thing',
  name: 'thing',
  columns: [
    { ...base, name: 'id', field: 'id', type: 'string', isId: true, primaryKey: true },
    { ...base, name: 'count', field: 'count', type: 'number' },
    { ...base, name: 'flag', field: 'flag', type: 'boolean' },
    { ...base, name: 'at', field: 'at', type: 'date' },
    { ...base, name: 'data', field: 'data', type: 'json' },
  ],
}

describe('createValueConverter', () => {
  const convert = createValueConverter({}, false)

  it('reads numbers, booleans, dates and JSON from text and integers', () => {
    const row = convert.output(table, {
      id: 'a',
      count: '7',
      flag: '1',
      at: '2026-01-01T00:00:00.000Z',
      data: '{"a":1}',
      extra: 'dropped',
    })

    expect(row).toEqual({
      id: 'a',
      count: 7,
      flag: true,
      at: new Date('2026-01-01T00:00:00.000Z'),
      data: { a: 1 },
    })
  })

  it('keeps values it cannot read, and nulls missing ones', () => {
    const row = convert.output(table, {
      flag: 'maybe',
      at: 'not a date',
      data: '{bad',
      count: undefined,
    })

    expect(row).toEqual({ flag: 'maybe', at: 'not a date', data: '{bad', count: null })
  })

  it.each([
    [0n, false],
    ['false', false],
    ['0', false],
    ['true', true],
    [true, true],
  ])('reads %s as the boolean %s', (value, expected) => {
    expect(convert.output(table, { flag: value }).flag).toBe(expected)
  })

  it('converts the values inside "in" lists and leaves nulls alone', () => {
    const where = convert.where(table, [
      { field: 'flag', value: [true, false], operator: 'in' },
      { field: 'at', value: null },
    ])

    expect(where).toEqual([
      { field: 'flag', value: [1, 0], operator: 'in' },
      { field: 'at', value: null, operator: 'eq' },
    ])
  })

  it('drops undefined values on input', () => {
    expect(convert.input(table, { flag: undefined, count: 2 })).toEqual({ count: 2 })
  })

  it('matches no row for a non-numeric id in serial mode', () => {
    const serial = createValueConverter({}, true)

    expect(serial.where(table, [{ field: 'id', value: 'abc' }])[0]?.value).toEqual([])
    expect(serial.where(table, [{ field: 'id', value: '12' }])[0]?.value).toBe(12)
    expect(serial.output(table, { id: 12 }).id).toBe('12')
  })
})
