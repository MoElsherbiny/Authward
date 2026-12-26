import { describe, expect, it } from 'vitest'
import { AuthwardError } from './errors'
import { mergeSchemas } from './merge-schema'
import { coreSchema } from './schema'

describe('mergeSchemas', () => {
  it('returns the core schema unchanged when no plugin adds anything', () => {
    expect(mergeSchemas(coreSchema, [])).toEqual(coreSchema)
  })

  it('adds a new model and new fields on an existing model', () => {
    const merged = mergeSchemas(coreSchema, [
      {
        source: 'twoFactor',
        schema: {
          user: { fields: { twoFactorEnabled: { type: 'boolean', required: false } } },
          twoFactor: { fields: { secret: { type: 'string', returned: false } } },
        },
      },
    ])

    expect(merged.user?.fields.twoFactorEnabled).toEqual({ type: 'boolean', required: false })
    expect(merged.user?.fields.email).toBeDefined()
    expect(merged.twoFactor?.modelName).toBe('twoFactor')
  })

  it('keeps a custom table name', () => {
    const merged = mergeSchemas(coreSchema, [
      { source: 'app', schema: { user: { modelName: 'users' } } },
    ])

    expect(merged.user?.modelName).toBe('users')
  })

  it('names both sources when two define the same field', () => {
    const run = () =>
      mergeSchemas(coreSchema, [
        { source: 'pluginA', schema: { user: { fields: { role: { type: 'string' } } } } },
        { source: 'pluginB', schema: { user: { fields: { role: { type: 'number' } } } } },
      ])

    expect(run).toThrow(AuthwardError)
    expect(run).toThrow('"pluginB" and "pluginA" both define the field "user.role".')
  })

  it('lets two plugins share a field they define the same way', () => {
    // Arrange
    const attempts = { type: 'number', required: false } as const
    // Act
    const merged = mergeSchemas(coreSchema, [
      { source: 'a', schema: { verification: { fields: { attempts } } } },
      { source: 'b', schema: { verification: { fields: { attempts } } } },
    ])
    // Assert
    expect(merged.verification?.fields.attempts).toEqual(attempts)
  })

  it('rejects a plugin that redefines a core field', () => {
    const run = () =>
      mergeSchemas(coreSchema, [
        { source: 'x', schema: { user: { fields: { email: { type: 'string' } } } } },
      ])

    expect(run).toThrow('"x" and "core" both define the field "user.email".')
  })
})
