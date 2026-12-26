import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { AuthwardError } from '../domain/errors'
import type { StandardSchemaV1 } from './standard-schema'
import { validate } from './validate'

describe('validate', () => {
  it('returns the parsed value from a Zod schema', async () => {
    const schema = z.object({ email: z.email().transform((e) => e.toLowerCase()) })

    const value = await validate(schema, { email: 'MO@Example.com' }, 'body')

    expect(value).toEqual({ email: 'mo@example.com' })
  })

  it('throws VALIDATION_ERROR with the input name in each path', async () => {
    const schema = z.object({ email: z.email() })

    const error = await validate(schema, { email: 'nope' }, 'body').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(AuthwardError)
    expect(error).toMatchObject({ code: 'VALIDATION_ERROR', status: 400 })
    expect((error as AuthwardError).issues?.[0]?.path).toEqual(['body', 'email'])
  })

  it('works with any Standard Schema, including async ones with object path segments', async () => {
    const schema: StandardSchemaV1<unknown, string> = {
      '~standard': {
        version: 1,
        vendor: 'custom',
        validate: async () => ({ issues: [{ message: 'bad', path: [{ key: 'name' }, 0] }] }),
      },
    }

    const error = (await validate(schema, 'x', 'query').catch((e: unknown) => e)) as AuthwardError

    expect(error.issues).toEqual([{ path: ['query', 'name', 0], message: 'bad' }])
  })
})
