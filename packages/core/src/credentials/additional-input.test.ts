import { describe, expect, it } from 'vitest'
import { AuthwardError } from '../domain/errors'
import type { FieldDefinition } from '../domain/schema'
import type { AuthContext } from '../services/context'
import { readAdditionalInput } from './additional-input'

function contextWith(fields: Record<string, Partial<FieldDefinition>>): AuthContext {
  return { schema: { user: { fields } } } as unknown as AuthContext
}

const fields = {
  bio: { type: 'string', required: false },
  seats: { type: 'number', required: false },
  newsletter: { type: 'boolean', required: false },
  birthday: { type: 'date', required: false },
  tags: { type: 'json', required: false },
} as const

function issuesFor(body: Record<string, unknown>): string[] {
  try {
    readAdditionalInput(contextWith(fields), body)
    return []
  } catch (error) {
    if (!(error instanceof AuthwardError)) throw error
    return (error.issues ?? []).map((issue) => `${issue.path.join('.')}: ${issue.message}`)
  }
}

describe('reading extra user fields from a request', () => {
  it('accepts each type and turns dates into Date objects', () => {
    // Arrange
    const body = {
      bio: 'Engineer',
      seats: 3,
      newsletter: false,
      birthday: '1990-04-01',
      tags: ['a'],
    }

    // Act
    const values = readAdditionalInput(contextWith(fields), body)

    // Assert
    expect(values).toEqual({ ...body, birthday: new Date('1990-04-01') })
  })

  it('accepts a date given as a timestamp', () => {
    // Arrange
    const body = { birthday: 0 }

    // Act
    const values = readAdditionalInput(contextWith(fields), body)

    // Assert
    expect(values.birthday).toEqual(new Date(0))
  })

  it('refuses text over 10,000 characters, which could fill the database', () => {
    // Arrange
    const body = { bio: 'x'.repeat(10_001) }

    // Act
    const issues = issuesFor(body)

    // Assert
    expect(issues).toEqual(['body.bio: Expected a string'])
  })

  it('refuses numbers that are not finite, booleans as text and dates that do not parse', () => {
    // Arrange
    const body = { seats: Number.POSITIVE_INFINITY, newsletter: 'true', birthday: 'soon' }

    // Act
    const issues = issuesFor(body)

    // Assert
    expect(issues).toEqual([
      'body.seats: Expected a number',
      'body.newsletter: Expected a boolean',
      'body.birthday: Expected a date',
    ])
  })

  it('refuses a date given as an object', () => {
    // Arrange
    const body = { birthday: { toString: () => '1990-04-01' } }

    // Act
    const issues = issuesFor(body)

    // Assert
    expect(issues).toEqual(['body.birthday: Expected a date'])
  })

  it('skips missing required fields only for a partial update', () => {
    // Arrange
    const context = contextWith({ company: { type: 'string', required: true } })

    // Act
    const partial = readAdditionalInput(context, {}, true)
    const full = () => readAdditionalInput(context, {})

    // Assert
    expect(partial).toEqual({})
    expect(full).toThrow(AuthwardError)
  })

  it('reads nothing when the schema has no user table', () => {
    // Arrange
    const context = { schema: {} } as unknown as AuthContext

    // Act
    const values = readAdditionalInput(context, { bio: 'x' })

    // Assert
    expect(values).toEqual({})
  })
})
