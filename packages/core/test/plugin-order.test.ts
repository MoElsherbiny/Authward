import { describe, expect, it } from 'vitest'
import type { AuthPlugin } from '../src/plugins/types'
import { emailAuth } from './fixtures/email-auth'

const plugin = (id: string, rest: Partial<AuthPlugin> = {}): AuthPlugin => ({ id, ...rest })
const create = (plugins: AuthPlugin[]) => () => emailAuth({ plugins })
const invalid = (message: string) =>
  expect.objectContaining({
    code: 'INVALID_OPTIONS',
    message: expect.stringContaining(message) as string,
  })

describe('plugin order', () => {
  it('refuses a plugin listed before one it must run after', () => {
    // Arrange
    const cleaner = plugin('cleaner', { runsAfter: ['log'] })
    const log = plugin('log')

    // Act and Assert
    expect(create([cleaner, log])).toThrowError(invalid('list "cleaner" after "log"'))
    expect(create([log, cleaner])).not.toThrow()
  })

  it('refuses a plugin listed after one it must run before', () => {
    // Arrange
    const first = plugin('first', { runsBefore: ['second'] })
    const second = plugin('second')

    // Act and Assert
    expect(create([second, first])).toThrowError(invalid('list "first" before "second"'))
    expect(create([first, second])).not.toThrow()
  })

  it('ignores plugins that are not used', () => {
    // Act and Assert
    expect(create([plugin('a', { runsAfter: ['x'], runsBefore: ['y'] })])).not.toThrow()
  })

  it('gives validate the path of every endpoint', () => {
    // Arrange
    let paths: readonly string[] = []
    const checker = plugin('checker', {
      validate(_resolved, all) {
        paths = all
      },
    })

    // Act
    create([checker])()

    // Assert
    expect(paths).toContain('/change-email')
  })
})
