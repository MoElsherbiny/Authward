import { describe, expect, it } from 'vitest'
import { createIdGenerator, randomBytes, randomString } from './random'

describe('random', () => {
  it('returns the requested number of bytes', () => {
    expect(randomBytes(32)).toHaveLength(32)
  })

  it('returns strings of the requested length from the alphabet', () => {
    const value = randomString(64, 'ab')

    expect(value).toHaveLength(64)
    expect(value).toMatch(/^[ab]+$/)
  })

  it('does not repeat values', () => {
    const values = new Set(Array.from({ length: 200 }, () => randomString(16)))

    expect(values.size).toBe(200)
  })

  it('rejects an alphabet that is too small', () => {
    expect(() => randomString(4, 'a')).toThrow(RangeError)
  })

  it('makes 32-character random ids, UUIDs, custom ids or none', () => {
    expect(createIdGenerator('random')?.()).toMatch(/^[A-Za-z0-9]{32}$/)
    expect(createIdGenerator('uuid')?.()).toMatch(/^[0-9a-f-]{36}$/)
    expect(createIdGenerator(() => 'fixed')?.()).toBe('fixed')
    expect(createIdGenerator(false)).toBeUndefined()
    expect(createIdGenerator('serial')).toBeUndefined()
  })
})
