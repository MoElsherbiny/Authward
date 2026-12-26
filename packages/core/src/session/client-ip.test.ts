import { describe, expect, it } from 'vitest'
import { getClientIp, getUserAgent } from './client-ip'
import { isIpAddress } from './ip-address'

describe('getClientIp', () => {
  it('reads nothing when no header is trusted', () => {
    const headers = new Headers({ 'x-forwarded-for': '1.2.3.4' })
    expect(getClientIp(headers, [])).toBeNull()
  })

  it('uses the last entry of a forwarded list, which the nearest proxy added', () => {
    const headers = new Headers({ 'x-forwarded-for': '6.6.6.6, 10.0.0.1, 203.0.113.9' })
    expect(getClientIp(headers, ['x-forwarded-for'])).toBe('203.0.113.9')
  })

  it('tries trusted headers in order and skips values that are not addresses', () => {
    // Arrange
    const headers = new Headers({ 'cf-connecting-ip': 'not-an-ip', 'x-real-ip': '2001:db8::1' })

    // Act
    const ip = getClientIp(headers, ['cf-connecting-ip', 'x-real-ip'])

    // Assert
    expect(ip).toBe('2001:db8::1')
  })
})

describe('isIpAddress', () => {
  it('accepts IPv4, IPv6, and IPv4-mapped IPv6 and rejects invalid addresses', () => {
    expect(isIpAddress('192.168.0.1')).toBe(true)
    expect(isIpAddress('::1')).toBe(true)
    expect(isIpAddress('2001:db8::1')).toBe(true)
    expect(isIpAddress('::ffff:192.0.2.1')).toBe(true)
    expect(isIpAddress('::FFFF:10.0.0.1')).toBe(true)
    expect(isIpAddress('fe80::1%eth0')).toBe(true)
    expect(isIpAddress('256.1.1.1')).toBe(false)
    expect(isIpAddress('1.2.3')).toBe(false)
    expect(isIpAddress('::ffff:999.0.0.1')).toBe(false)
    expect(isIpAddress(':::')).toBe(false)
    expect(isIpAddress('1::2::3')).toBe(false)
    expect(isIpAddress('2001:db8:1:2:3:4:5:6:7')).toBe(false)
    expect(isIpAddress('<script>')).toBe(false)
  })
})

describe('getUserAgent', () => {
  it('cuts long user agents and gives null when missing', () => {
    expect(getUserAgent(new Headers({ 'user-agent': 'x'.repeat(600) }))?.length).toBe(512)
    expect(getUserAgent(new Headers())).toBeNull()
  })
})
