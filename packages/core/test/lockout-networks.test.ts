import { describe, expect, it } from 'vitest'
import { emailAuth, PASSWORD, request, signUp } from './fixtures/email-auth'

const LOCKOUT = { maxFailures: 3, window: 600, duration: 900 }
const EMAIL = 'ada@example.com'

async function app(storage: 'memory' | 'database' = 'memory') {
  const { auth } = emailAuth({
    emailAndPassword: { enabled: true, lockout: LOCKOUT },
    rateLimit: { enabled: false, storage },
    advanced: { ipAddressHeaders: ['x-real-ip'] },
  })
  await signUp(auth)
  const signIn = async (ip: string, password = 'wrong password here') => {
    const req = request('/sign-in/email', { body: { email: EMAIL, password } })
    req.headers.set('x-real-ip', ip)
    return (await auth.handler(req)).status
  }
  const fail = async (ip: string, times: number) => {
    for (let i = 0; i < times; i++) await signIn(ip)
  }
  return { signIn, fail }
}

describe('account lockout by network', () => {
  it('lets the owner in while one other client keeps guessing', async () => {
    const { signIn, fail } = await app()
    await fail('203.0.113.1', 60)

    expect(await signIn('203.0.113.1', PASSWORD)).toBe(429)
    expect(await signIn('198.51.100.7', PASSWORD)).toBe(200)
  })

  it('counts one IPv6 network as one client', async () => {
    const { signIn } = await app()
    for (const host of ['1', '2', '3']) await signIn(`2001:db8:1:2::${host}`)

    expect(await signIn('2001:db8:1:2::4', PASSWORD)).toBe(429)
  })

  it.each(['memory', 'database'] as const)(
    'locks everyone out once five networks used their tries, with counts in %s',
    async (storage) => {
      const { signIn, fail } = await app(storage)
      for (let i = 1; i <= 5; i++) await fail(`203.0.113.${i}`, 3)

      expect(await signIn('198.51.100.7', PASSWORD)).toBe(429)
    },
  )

  it('starts both counts again after the right password', async () => {
    const { signIn, fail } = await app()
    for (let i = 1; i <= 4; i++) await fail(`203.0.113.${i}`, 3)
    await signIn('198.51.100.7', PASSWORD)
    await fail('198.51.100.8', 3)

    expect(await signIn('198.51.100.9', PASSWORD)).toBe(200)
  })
})
