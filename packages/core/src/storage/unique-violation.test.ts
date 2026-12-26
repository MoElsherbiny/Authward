import { describe, expect, it } from 'vitest'
import { isUniqueViolation } from './unique-violation'

describe('isUniqueViolation', () => {
  it.each([
    ['postgres', { code: '23505' }],
    ['mysql', { code: 'ER_DUP_ENTRY', errno: 1062 }],
    ['sqlite', new Error('UNIQUE constraint failed: user.email')],
    ['sql server', { number: 2627 }],
    ['mongodb', { code: 11000 }],
    ['prisma', { code: 'P2002' }],
    ['wrapped', new Error('query failed', { cause: { code: '23505' } })],
  ])('spots %s errors', (_name, error) => {
    expect(isUniqueViolation(error)).toBe(true)
  })

  it.each([null, 'text', new Error('timeout'), { code: '42P01' }])('ignores %s', (error) => {
    expect(isUniqueViolation(error)).toBe(false)
  })
})
