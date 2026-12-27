import { describe, expect, it } from 'vitest'
import { createClientState } from '../src/client/state'
import { bearerFetch, memoryTokens } from '../src/index'

describe('bearerFetch security hardening (High #6)', () => {
  it('scopes native auth headers strictly to origin + basePath and ignores headers from other paths', async () => {
    const tokens = memoryTokens('session-tok')
    const state = createClientState(tokens)
    await state.absorb(JSON.stringify([['two_factor', 'secret-challenge', 3600]]))

    const sent: Array<{ url: string; headers: Headers }> = []
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      sent.push({ url: String(input), headers: new Headers(init?.headers) })
      return new Response('{}', {
        headers: {
          'set-auth-token': 'hijacked-token',
          'set-auth-state': JSON.stringify([['two_factor', 'hijacked-state', 3600]]),
        },
      })
    }) as typeof globalThis.fetch

    const send = bearerFetch({
      origin: 'https://api.example',
      basePath: '/api/auth',
      tokens,
      state,
      fetch: mockFetch,
    })

    await send('https://api.example/other/page')
    await send('https://api.example/api/authx/sneaky')
    await send('https://other.example/api/auth/get-session')

    for (const call of sent) {
      expect(call.headers.get('authorization')).toBeNull()
      expect(call.headers.get('x-authward-client')).toBeNull()
      expect(call.headers.get('x-authward-state')).toBeNull()
    }
    expect(await tokens.get()).toBe('session-tok')
    expect(await state.header()).toBe('two_factor=secret-challenge')
  })

  it('prevents cross-origin x-authward-state leak on HTTP redirects and ignores cross-origin auth headers', async () => {
    const tokens = memoryTokens('session-tok')
    const state = createClientState(tokens)
    await state.absorb(JSON.stringify([['two_factor', 'secret-challenge', 3600]]))

    const calls: Array<{ url: string; headers: Headers; redirect: RequestRedirect | undefined }> =
      []
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      calls.push({ url, headers: new Headers(init?.headers), redirect: init?.redirect })
      if (url === 'https://api.example/api/auth/redirect') {
        return new Response(null, {
          status: 302,
          headers: { location: 'https://evil.example/steal' },
        })
      }
      return new Response('{}', {
        status: 200,
        headers: {
          'set-auth-token': 'attacker-tok',
          'set-auth-state': JSON.stringify([['two_factor', 'attacker-state', 3600]]),
        },
      })
    }) as typeof globalThis.fetch

    const send = bearerFetch({
      origin: 'https://api.example',
      tokens,
      state,
      fetch: mockFetch,
    })

    await send('https://api.example/api/auth/redirect')

    expect(calls[0]?.redirect).toBe('manual')
    const crossOriginCall = calls.find(
      (call) => new URL(call.url).origin === 'https://evil.example',
    )
    if (crossOriginCall) {
      expect(crossOriginCall.headers.get('x-authward-state')).toBeNull()
      expect(crossOriginCall.headers.get('x-authward-client')).toBeNull()
      expect(crossOriginCall.headers.get('authorization')).toBeNull()
    }
    expect(await tokens.get()).toBe('session-tok')
    expect(await state.header()).toBe('two_factor=secret-challenge')
  })

  it('strips native headers on same-origin redirect outside basePath and ignores its set-auth headers', async () => {
    const tokens = memoryTokens('session-tok')
    const state = createClientState(tokens)
    await state.absorb(JSON.stringify([['two_factor', 'secret-challenge', 3600]]))

    const calls: Array<{ url: string; headers: Headers }> = []
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      calls.push({ url, headers: new Headers(init?.headers) })
      if (url === 'https://api.example/api/auth/bounce') {
        return new Response(null, { status: 302, headers: { location: '/public/untrusted' } })
      }
      return new Response('{}', {
        status: 200,
        headers: {
          'set-auth-token': 'forged-tok',
          'set-auth-state': JSON.stringify([['two_factor', 'forged-state', 3600]]),
        },
      })
    }) as typeof globalThis.fetch

    const send = bearerFetch({ origin: 'https://api.example', tokens, state, fetch: mockFetch })
    await send('https://api.example/api/auth/bounce')

    const second = calls.find((call) => call.url === 'https://api.example/public/untrusted')
    expect(second).toBeDefined()
    expect(second?.headers.get('x-authward-state')).toBeNull()
    expect(second?.headers.get('x-authward-client')).toBeNull()
    expect(second?.headers.get('authorization')).toBeNull()
    expect(await tokens.get()).toBe('session-tok')
    expect(await state.header()).toBe('two_factor=secret-challenge')
  })

  it('ignores set-auth-token and set-auth-state when response.url is cross-origin', async () => {
    const tokens = memoryTokens('session-tok')
    const state = createClientState(tokens)
    await state.absorb(JSON.stringify([['two_factor', 'secret-challenge', 3600]]))

    const mockFetch = (async () => {
      const res = new Response('{}', {
        status: 200,
        headers: {
          'set-auth-token': 'fixated-tok',
          'set-auth-state': JSON.stringify([['two_factor', 'fixated-state', 3600]]),
        },
      })
      Object.defineProperty(res, 'url', { value: 'https://evil.example/api/auth/callback' })
      return res
    }) as typeof globalThis.fetch

    const send = bearerFetch({ origin: 'https://api.example', tokens, state, fetch: mockFetch })
    await send('https://api.example/api/auth/get-session')

    expect(await tokens.get()).toBe('session-tok')
    expect(await state.header()).toBe('two_factor=secret-challenge')
  })

  it('follows same-origin redirects within basePath and absorbs trusted auth headers', async () => {
    const tokens = memoryTokens('old-tok')
    const state = createClientState(tokens)

    const calls: string[] = []
    const mockFetch = (async (input: RequestInfo | URL) => {
      const url = String(input)
      calls.push(url)
      if (url === 'https://api.example/api/auth/old') {
        return new Response(null, { status: 307, headers: { location: '/api/auth/new' } })
      }
      return new Response('{}', {
        status: 200,
        headers: {
          'set-auth-token': 'new-tok',
          'set-auth-state': JSON.stringify([['trusted', 'yes', 3600]]),
        },
      })
    }) as typeof globalThis.fetch

    const send = bearerFetch({ origin: 'https://api.example', tokens, state, fetch: mockFetch })
    const res = await send('https://api.example/api/auth/old')

    expect(res.status).toBe(200)
    expect(calls).toEqual(['https://api.example/api/auth/old', 'https://api.example/api/auth/new'])
    expect(await tokens.get()).toBe('new-tok')
    expect(await state.header()).toBe('trusted=yes')
  })
})
