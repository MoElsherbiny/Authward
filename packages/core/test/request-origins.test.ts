import { describe, expect, it, vi } from 'vitest'
import { isTrustedOrigin, readOriginPattern } from '../src/options/origin-pattern'
import type { AuthOptions } from '../src/options/types'
import { emailAuth, PASSWORD } from './fixtures/email-auth'

const refused = (value: string) => 'problem' in readOriginPattern(value)

describe('origin patterns', () => {
  it('matches one label and never a foreign host', () => {
    // Arrange
    const trusted = ['https://*.example.com', 'https://pr-*.dev.example.com']
    const check = (origin: string) => isTrustedOrigin(origin, trusted)

    // Act
    const inside = ['https://a.example.com', 'https://pr-12.dev.example.com'].map(check)
    const outside = [
      'https://example.com',
      'https://a.b.example.com',
      'https://evil.com/.example.com',
      'https://a.example.com.evil.com',
      'https://evilexample.com',
      'https://x@evil.com#.example.com',
      'http://a.example.com',
      'https://a.example.com:8443',
      'https://.example.com',
      'https://main.dev.example.com',
    ].map(check)

    // Assert
    expect(inside).toEqual([true, true])
    expect(outside).toEqual(outside.map(() => false))
  })

  it('refuses patterns that could trust strangers', () => {
    // Act
    const bad = [
      'https://*',
      'https://*.com',
      'https://*.co.uk',
      'https://*.vercel.app',
      'https://*-team.vercel.app',
      'https://*.eu.ngrok.io',
      'https://a.*.example.com',
      'https://*.*.example.com',
      'https://example.*',
      'http://*.example.com',
      'https://*.example.com/path',
      '*.example.com',
    ].filter((value) => !refused(value))

    // Assert
    expect(bad).toEqual([])
    expect(refused('http://*.localhost:3000')).toBe(false)
  })
})

/** Asks for a reset link on `origin` and returns the status and the link's origin. */
async function resetFrom(options: Partial<AuthOptions>, origin: string) {
  const { auth, outbox } = emailAuth(options)
  const send = (path: string, body: unknown) =>
    auth.handler(
      new Request(`${origin}/api/auth${path}`, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    )
  const up = await send('/sign-up/email', { name: 'A', email: 'a@b.co', password: PASSWORD })
  const response = await send('/request-password-reset', { email: 'a@b.co' })
  const url = outbox.reset[0]?.url
  return { up, status: response.status, link: url && new URL(url).origin }
}

describe('baseURL per request', () => {
  const baseURL = {
    allowed: ['https://app.example.com', 'https://*.example.com'],
    fallback: 'https://app.example.com',
  }

  it('builds links on the allowed host the request came in on', async () => {
    // Act
    const { status, link, up } = await resetFrom({ baseURL }, 'https://acme.example.com')

    // Assert
    expect(status).toBe(200)
    expect(link).toBe('https://acme.example.com')
    expect(up.headers.get('set-cookie')).toContain('__Host-')
  })

  it('refuses a post from a forged host, which would point links elsewhere', async () => {
    // Act
    const { status, link } = await resetFrom({ baseURL }, 'https://evil.com')

    // Assert
    expect(status).toBe(403)
    expect(link).toBeUndefined()
  })

  it('takes customer domains from functions, and skips origins that are not valid', async () => {
    // Arrange
    const domains = ['https://login.customer.com']
    const warn = vi.fn()

    // Act
    const { status, link } = await resetFrom(
      {
        baseURL: ({ request }) =>
          domains.find((domain) => request?.url.startsWith(`${domain}/`)) ?? 'https://app.test',
        trustedOrigins: async () => [...domains, 'https://*.vercel.app'],
        logger: { log: warn },
      },
      'https://login.customer.com',
    )

    // Assert
    expect(status).toBe(200)
    expect(link).toBe('https://login.customer.com')
    expect(JSON.stringify(warn.mock.calls)).toContain('*.vercel.app')
  })

  it('reads the host header for server calls that have no request', async () => {
    // Arrange
    const { auth } = emailAuth({ baseURL })
    const seen: string[] = []
    const context = await auth.$context
    const { contextForCall } = await import('../src/services/request-context')

    // Act
    for (const host of ['acme.example.com', 'evil.com']) {
      const headers = new Headers({ host })
      seen.push(String((await contextForCall(context, { headers, request: undefined })).baseURL))
    }

    // Assert
    expect(seen).toEqual(['https://acme.example.com', 'https://app.example.com'])
  })
})
