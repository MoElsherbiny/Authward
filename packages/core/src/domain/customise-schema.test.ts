import { describe, expect, it } from 'vitest'
import { customiseSchema } from './customise-schema'
import { AuthwardError } from './errors'
import { coreSchema } from './schema'

const run = (custom: Partial<Parameters<typeof customiseSchema>[1]>) => () =>
  customiseSchema(coreSchema, { plugins: [], ...custom })

describe('customiseSchema', () => {
  it('adds extra user and session fields', () => {
    const schema = customiseSchema(coreSchema, {
      plugins: [],
      additionalFields: {
        user: { plan: { type: 'string', defaultValue: 'free' } },
        session: { device: { type: 'string', required: false } },
      },
    })

    expect(schema.user?.fields.plan).toEqual({ type: 'string', defaultValue: 'free' })
    expect(schema.session?.fields.device?.required).toBe(false)
  })

  it('renames tables and columns', () => {
    const schema = customiseSchema(coreSchema, {
      plugins: [],
      models: { session: { modelName: 'sessions', fields: { userId: 'user_id' } } },
    })

    expect(schema.session?.modelName).toBe('sessions')
    expect(schema.session?.fields.userId?.fieldName).toBe('user_id')
  })

  it.each([
    [{ models: { nope: {} } }, 'models.nope'],
    [{ models: { user: { fields: { nope: 'x' } } } }, 'models.user.fields.nope'],
    [{ models: { user: { fields: { name: 'full name' } } } }, 'models.user.fields.name'],
    [{ models: { user: { modelName: 'users; drop' } } }, 'models.user.modelName'],
    [{ additionalFields: { user: { 'bad-name': { type: 'string' as const } } } }, 'bad-name'],
  ])('rejects a bad customisation (%#)', (custom, option) => {
    expect(run(custom)).toThrow(AuthwardError)
    expect(run(custom)).toThrow(option)
  })

  it('refuses an extra field that clashes with a core field', () => {
    const clash = run({ additionalFields: { user: { email: { type: 'string' } } } })

    expect(clash).toThrow('"user.additionalFields" and "core"')
  })

  it('closes plugin fields on user and session to request input unless the plugin opens them', () => {
    // Arrange
    const plugin = {
      source: 'example',
      schema: {
        user: { fields: { locked: { type: 'boolean' }, open: { type: 'string', input: true } } },
        session: { fields: { device: { type: 'string' } } },
      },
    } as const

    // Act
    const schema = customiseSchema(coreSchema, {
      plugins: [plugin],
      additionalFields: { user: { plan: { type: 'string' } } },
    })

    // Assert
    expect(schema.user?.fields.locked?.input).toBe(false)
    expect(schema.user?.fields.open?.input).toBe(true)
    expect(schema.session?.fields.device?.input).toBe(false)
    expect(schema.user?.fields.plan?.input).toBeUndefined()
  })
})
