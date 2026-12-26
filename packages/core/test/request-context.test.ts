import { describe, expect, it, vi } from 'vitest'
import type { AuthOptions } from '../src/options/types'
import { contextForCall } from '../src/services/request-context'
import { emailAuth, PASSWORD, request, signUp } from './fixtures/email-auth'

/** The base URL worked out for a server call with these headers. */
async function baseFor(baseURL: AuthOptions['baseURL'], headers: Record<string, string> = {}) {
  const log = vi.fn()
  const { auth } = emailAuth({ ...(baseURL === undefined ? {} : { baseURL }), logger: { log } })
  const input = { headers: new Headers(headers), request: undefined }
  const { baseURL: found } = await contextForCall(await auth.$context, input)
  return { found, logged: JSON.stringify(log.mock.calls) }
}

describe('working out baseURL for a call', () => {
  const list = { allowed: ['http://localhost:3000', 'https://a.test'], fallback: 'https://f.test' }

  it('uses the fallback for a missing or malformed host', async () => {
    // Act and assert
    expect((await baseFor(list)).found).toBe('https://f.test')
    expect((await baseFor(list, { host: 'a.test/evil' })).found).toBe('https://f.test')
    expect((await baseFor(list, { host: 'a.test:99999' })).found).toBe('https://f.test')
  })

  it('reads a local host as http, and the host a proxy forwarded', async () => {
    // Act and assert
    expect((await baseFor(list, { host: 'localhost:3000' })).found).toBe('http://localhost:3000')
    const forwarded = { host: 'inner:80', 'x-forwarded-host': 'a.test' }
    expect((await baseFor(list, forwarded)).found).toBe('https://a.test')
  })

  it('ignores a function answer that is not a web address, and says so', async () => {
    // Act
    const none = await baseFor(() => undefined)
    const script = await baseFor(() => 'javascript:alert(1)')
    const junk = await baseFor(async () => 'not a url')

    // Assert
    expect([none.found, script.found, junk.found]).toEqual([undefined, undefined, undefined])
    expect(script.logged).toContain('not an http or https URL')
  })

  it.each([
    [{ allowed: ['https://a.test'] }, 'baseURL'],
    [{ allowed: 'https://a.test', fallback: 'https://a.test' }, 'baseURL.allowed'],
    [{ allowed: [], fallback: 'ftp://a.test' }, 'baseURL.fallback'],
  ])('refuses a bad setting at start-up (%j)', (baseURL, option) => {
    // Act
    const make = () => emailAuth({ baseURL: baseURL as never })

    // Assert
    expect(make).toThrow(`"${option}"`)
  })
})

describe('the known device cookie', () => {
  it('is ignored when changed, and remembers more than one account', async () => {
    // Arrange
    const { auth } = emailAuth()
    await signUp(auth)
    await signUp(auth, 'bob@example.com')
    const signIn = (email: string, cookie = '', password = PASSWORD) =>
      auth.handler(request('/sign-in/email', { cookie, body: { email, password } }))
    const deviceOf = (response: Response) =>
      response.headers
        .getSetCookie()
        .find((line) => line.includes('known_device'))
        ?.split(';')[0] ?? ''
    const first = deviceOf(await signIn('ada@example.com'))
    const both = deviceOf(await signIn('bob@example.com', first))
    for (let i = 0; i < 10; i++) await signIn('ada@example.com', '', 'a wrong password')

    // Act
    const changed = await signIn('ada@example.com', `${both.slice(0, -4)}AAAA`)
    const known = await signIn('ada@example.com', both)

    // Assert
    expect(changed.status).toBe(429)
    expect(known.status).toBe(200)
  })
})
