import { describe, expect, it, vi } from 'vitest'
import type { Logger } from '../logger/logger'
import { warnAboutUnknownOptions } from './known-options'

const warnings = (options: object): string[] => {
  const warn = vi.fn<(message: string) => void>()
  warnAboutUnknownOptions(options as never, { warn } as unknown as Logger)
  return warn.mock.calls.map(([message]) => message)
}

describe('warnAboutUnknownOptions', () => {
  it('names misspelled options, also inside a group', () => {
    expect(warnings({ emailAndPasword: {}, rateLimit: { enabld: true } })).toEqual([
      'Unknown options do nothing. Check the spelling of: emailAndPasword, rateLimit.enabld.',
    ])
  })

  it('says nothing about options that exist', () => {
    expect(
      warnings({ secret: 's', rateLimit: { enabled: true }, advanced: { waitUntil: () => {} } }),
    ).toEqual([])
  })
})
