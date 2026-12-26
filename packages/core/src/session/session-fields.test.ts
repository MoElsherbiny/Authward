import { describe, expect, it } from 'vitest'
import type { ModelDefinition } from '../domain/schema'
import { checkSessionValues, extraSessionValues } from './session-fields'

const model: ModelDefinition = {
  modelName: 'session',
  fields: {
    userId: { type: 'string' },
    theme: { type: 'string', required: false, input: true },
    level: { type: 'number', input: true },
    orgId: { type: 'string', required: false },
  },
}

function issuesOf(run: () => unknown): unknown {
  try {
    run()
  } catch (error) {
    expect(error).toMatchObject({ code: 'VALIDATION_ERROR' })
    return (error as { issues: { path: string[]; message: string }[] }).issues.map(
      ({ path, message }) => [path.join('.'), message],
    )
  }
  throw new Error('Expected the values to be refused.')
}

describe('checkSessionValues', () => {
  it('keeps valid values, clears an optional field and skips undefined', () => {
    // Act
    const values = checkSessionValues(model, { theme: null, level: 2, orgId: undefined })

    // Assert
    expect(values).toEqual({ theme: null, level: 2 })
  })

  it('names every field that is built in, unknown, required or of the wrong type', () => {
    // Arrange
    const values = { userId: 'someone-else', constructor: 'x', level: null, theme: 5 }

    // Act
    const issues = issuesOf(() => checkSessionValues(model, values))

    // Assert
    expect(issues).toEqual([
      ['body.userId', 'This session field cannot be set here.'],
      ['body.constructor', 'This session field cannot be set here.'],
      ['body.level', 'Required'],
      ['body.theme', 'Expected a string'],
    ])
  })

  it('lets only the server set a field that is not marked as input', () => {
    // Act
    const server = checkSessionValues(model, { orgId: 'org-1' })
    const client = issuesOf(() => checkSessionValues(model, { orgId: 'org-1' }, true))

    // Assert
    expect(server).toEqual({ orgId: 'org-1' })
    expect(client).toEqual([['body.orgId', 'This session field cannot be set here.']])
  })
})

describe('extraSessionValues', () => {
  it('carries over only the extra fields that have a value', () => {
    // Act
    const values = extraSessionValues(model, { userId: 'u1', theme: 'dark', level: undefined })

    // Assert
    expect(values).toEqual({ theme: 'dark' })
  })
})
