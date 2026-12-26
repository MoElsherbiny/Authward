import { expect, it } from 'vitest'
import { failureMessage, formatTime, sections } from '../src/panel/view'

it('shows the actual policy and safe fallbacks when request metadata is missing', () => {
  const at = new Date(0).toISOString()
  const view = sections(
    {
      user: { id: 'u1', name: '', email: 'user@example.test', emailVerified: true },
      session: { id: 's1', createdAt: at, expiresAt: at, ipAddress: null, userAgent: null },
      settings: {
        basePath: '',
        baseURL: null,
        secureCookies: null,
        cookiePrefix: 'ag',
        rateLimit: false,
      },
      events: [{ type: 'login', at, ipAddress: '192.0.2.1', userAgent: null }],
      plugins: [],
    },
    [],
  )
  const values = view.flatMap((section) => section.rows.map((row) => row.value))
  expect(values).toEqual(
    expect.arrayContaining([
      'u1',
      'Unknown',
      '/',
      'from trusted request origins',
      'per request',
      'off',
      expect.stringContaining('verified'),
      expect.stringContaining('192.0.2.1'),
    ]),
  )
  expect(formatTime('invalid')).toBe('invalid')
  expect(failureMessage(429)).toContain('Wait')
  expect(failureMessage(503)).toContain('503')
})
