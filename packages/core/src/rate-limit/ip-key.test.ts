import { describe, expect, it } from 'vitest'
import { rateLimitKey } from './ip-key'

describe('rateLimitKey', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['::ffff:203.0.113.7', '203.0.113.7'],
    ['2001:db8:1:2:aaaa:bbbb:cccc:dddd', '2001:db8:1:2::/64'],
    ['2001:0db8:0001:0002::1', '2001:db8:1:2::/64'],
    ['[2001:db8::1]', '2001:db8:0:0::/64'],
    ['fe80::1%eth0', 'fe80:0:0:0::/64'],
    ['::1', '0:0:0:0::/64'],
  ])('groups %s as %s', (ip, expected) => {
    // Act
    const key = rateLimitKey(ip)

    // Assert
    expect(key).toBe(expected)
  })

  it('puts two addresses from one /64 in the same group', () => {
    // Act
    const first = rateLimitKey('2001:db8:1:2::1')
    const second = rateLimitKey('2001:db8:1:2:ffff::9')

    // Assert
    expect(first).toBe(second)
  })

  it.each(['1:2:3::4::5', '1:2:3', 'not-an-ip'])(
    'keeps %s as it is when it cannot be read',
    (ip) => {
      // Act
      const key = rateLimitKey(ip)

      // Assert
      expect(key).toBe(ip)
    },
  )
})
