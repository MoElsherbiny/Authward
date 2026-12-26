import { describe, expect, it, vi } from 'vitest'
import type { AuthOptions } from '../src/options/types'
import { getClientIp } from '../src/session/client-ip'
import { setConnectionAddress } from '../src/session/connection-address'
import { emailAuth, request } from './fixtures/email-auth'

const from = (value: string, proxies?: number | string[]) =>
  getClientIp(new Headers({ 'x-forwarded-for': value }), ['x-forwarded-for'], proxies)

describe('client IP behind proxies', () => {
  it('skips a known number of proxies, or the ones in known ranges', () => {
    // Arrange
    const chain = '6.6.6.6, 203.0.113.9, 198.51.100.7'

    // Act and assert
    expect(from(chain)).toBe('198.51.100.7')
    expect(from(chain, 2)).toBe('203.0.113.9')
    expect(from(chain, ['198.51.100.0/24'])).toBe('203.0.113.9')
    expect(from('2001:db8::9, 10.1.2.3, ::ffff:10.0.0.4', ['10.0.0.0/8'])).toBe('2001:db8::9')
    expect(from('203.0.113.9', 3)).toBeNull()
    expect(from('10.0.0.1', ['10.0.0.0/8'])).toBeNull()
    expect(from('6.6.6.6, not-an-ip', ['10.0.0.0/8'])).toBeNull()
  })

  it('reads an address with a port', () => {
    // Act and assert
    expect(from('1.2.3.4:5678')).toBe('1.2.3.4')
    expect(from('[2001:db8::1]:443')).toBe('2001:db8::1')
    expect(from('2001:db8:0:0:0:0:0:1:443')).toBe('2001:db8:0:0:0:0:0:1')
  })

  it('refuses a bad trustedProxies option', () => {
    // Arrange
    const make = (trustedProxies: number | string[]) => () =>
      emailAuth({ advanced: { trustedProxies } })

    // Act and assert
    expect(make(0)).toThrow('trustedProxies')
    expect(make(['10.0.0.0/40'])).toThrow('trustedProxies[0]')
  })
})

/** Sends sign-ins that differ only in the address that connected. */
function signIns(extra: Partial<AuthOptions> = {}) {
  const log = vi.fn()
  const { auth } = emailAuth({ logger: { log }, ...extra })
  let sent = 0
  const send = async (address?: string) => {
    sent += 1
    const body = { email: `user${sent}@b.co`, password: 'wrong password here' }
    const req = request('/sign-in/email', { body })
    setConnectionAddress(req, address)
    return (await auth.handler(req)).status
  }
  return { auth, send, log }
}

describe('rate limits without an IP header', () => {
  it('share one looser limit on sign-in, so they are never off', async () => {
    // Arrange
    const { send, log } = signIns()

    // Act
    const statuses: number[] = []
    for (let i = 0; i < 61; i++) statuses.push(await send())

    // Assert
    expect(statuses.slice(0, 60)).not.toContain(429)
    expect(statuses[60]).toBe(429)
    const warnings = log.mock.calls.filter(([, message]) => String(message).includes('client IP'))
    expect(warnings).toHaveLength(1)
  })

  it('use the address that connected when the adapter passes it on', async () => {
    // Arrange
    const { send } = signIns()
    for (let i = 0; i < 3; i++) await send('203.0.113.9')

    // Act
    const same = await send('203.0.113.9')
    const other = await send('203.0.113.10')
    const proxy = await send('10.0.0.1')

    // Assert
    expect([same, other, proxy]).toEqual([429, 401, 401])
  })

  it('leave paths with no rule of their own alone, and can be skipped', async () => {
    // Arrange
    const { auth } = signIns({ rateLimit: { max: 1 } })
    const skipping = signIns({ rateLimit: { withoutIp: 'skip' } })

    // Act
    const reads: number[] = []
    for (let i = 0; i < 30; i++) reads.push((await auth.handler(request('/get-session'))).status)
    const tries: number[] = []
    for (let i = 0; i < 65; i++) tries.push(await skipping.send())

    // Assert
    expect(new Set(reads)).toEqual(new Set([200]))
    expect(tries).not.toContain(429)
  }, 30_000)

  it('say when the header is set but holds no address', async () => {
    // Arrange
    const { send, log } = signIns({ advanced: { ipAddressHeaders: ['x-real-ip'] } })

    // Act
    await send()

    // Assert
    expect(JSON.stringify(log.mock.calls)).toContain('without a valid address')
  })
})
