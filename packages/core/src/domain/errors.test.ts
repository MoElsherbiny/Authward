import { describe, expect, it } from 'vitest'
import { AuthwardError, isAuthwardError } from './errors'

describe('AuthwardError', () => {
  it('uses the standard status and safe message for a core code', () => {
    const error = new AuthwardError('NOT_FOUND')

    expect(error.status).toBe(404)
    expect(error.message).toBe('Not found.')
    expect(error.name).toBe('AuthwardError')
  })

  it('accepts a custom message and status for a plugin code', () => {
    const error = new AuthwardError('TWO_FACTOR_REQUIRED', {
      status: 403,
      message: 'Enter your code.',
    })

    expect(error).toMatchObject({
      code: 'TWO_FACTOR_REQUIRED',
      status: 403,
      message: 'Enter your code.',
    })
  })

  it('defaults an unknown code to status 400', () => {
    expect(new AuthwardError('SOMETHING_ELSE').status).toBe(400)
  })

  it('serialises code, message and issues but never the cause', () => {
    const error = new AuthwardError('VALIDATION_ERROR', {
      issues: [{ path: ['email'], message: 'Invalid email' }],
      cause: new Error('database password is hunter2'),
    })

    const json = JSON.stringify(error)

    expect(JSON.parse(json)).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'The request input is invalid.',
      issues: [{ path: ['email'], message: 'Invalid email' }],
    })
    expect(json).not.toContain('hunter2')
  })

  it('is recognised by the type guard, including across realms via symbol brand', () => {
    expect(isAuthwardError(new AuthwardError('FORBIDDEN'))).toBe(true)
    expect(isAuthwardError(new Error('x'))).toBe(false)
    const crossRealm = Object.assign(new Error('Cross-realm'), {
      [Symbol.for('authward.error')]: true,
      code: 'FORBIDDEN',
      status: 403,
    })
    expect(isAuthwardError(crossRealm)).toBe(true)
  })
})
