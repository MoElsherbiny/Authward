import { describe, expect, it, vi } from 'vitest'
import { browserRedirect, createFetcher } from '../src/fetcher'
import { reviveDate } from '../src/revive'

function reply(body: unknown, status = 200) {
  return vi.fn(
    async (_url: RequestInfo | URL, _init?: RequestInit) =>
      new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }),
  )
}

describe('createFetcher', () => {
  it('builds the URL from origin, base path, path and query', async () => {
    // Arrange
    const send = reply({})
    const fetcher = createFetcher({ baseURL: 'https://a.test/', basePath: '/auth', fetch: send })

    // Act
    await fetcher({
      path: '/x',
      method: 'GET',
      query: { a: 1, b: undefined },
      options: { query: { c: 'y' } },
    })

    // Assert
    expect(send.mock.calls[0]?.[0]).toBe('https://a.test/auth/x?a=1&c=y')
  })

  it('sends JSON with cookies and merges headers', async () => {
    // Arrange
    const send = reply({ ok: true })
    const fetcher = createFetcher({
      baseURL: '',
      basePath: '/api/auth',
      fetch: send,
      headers: { a: '1' },
    })

    // Act
    const result = await fetcher({
      path: '/p',
      method: 'POST',
      body: { n: 1 },
      options: { headers: { b: '2' } },
    })

    // Assert
    const init = send.mock.calls[0]?.[1]
    const headers = new Headers(init?.headers)
    expect(init?.credentials).toBe('include')
    expect(init?.body).toBe('{"n":1}')
    expect([headers.get('a'), headers.get('b'), headers.get('content-type')]).toEqual([
      '1',
      '2',
      'application/json',
    ])
    expect(result).toEqual({ data: { ok: true }, error: null })
  })

  it('turns error responses into error results', async () => {
    // Arrange
    const issues = [{ path: ['email'], message: 'Bad' }]
    const fetcher = createFetcher({
      baseURL: '',
      basePath: '',
      fetch: reply({ code: 'X', message: 'M', issues }, 400),
    })

    // Act
    const result = await fetcher({ path: '/p', method: 'GET' })

    // Assert
    expect(result).toEqual({ data: null, error: { status: 400, code: 'X', message: 'M', issues } })
  })

  it('handles bodies that are not JSON, empty bodies and network failures', async () => {
    // Arrange
    const broken = createFetcher({ baseURL: '', basePath: '', fetch: reply('oops', 502) })
    const empty = createFetcher({ baseURL: '', basePath: '', fetch: reply('') })
    const offline = createFetcher({
      baseURL: '',
      basePath: '',
      fetch: () => Promise.reject(new Error('down')),
    })
    const signal = AbortSignal.timeout(1000)

    // Act
    const results = await Promise.all([
      broken({ path: '/p', method: 'GET' }),
      empty({ path: '/p', method: 'GET', options: { signal } }),
      offline({ path: '/p', method: 'GET' }),
    ])

    // Assert
    expect(results[0].error).toMatchObject({ status: 502, code: 'UNKNOWN_ERROR' })
    expect(results[1]).toEqual({ data: null, error: null })
    expect(results[2].error).toEqual({ status: 0, code: 'NETWORK_ERROR', message: 'down' })
  })

  it.each([200, 500])(
    'returns an error when the body breaks off after status %i',
    async (status) => {
      const cut = () =>
        new ReadableStream({
          start: (controller) => controller.error(new TypeError('terminated')),
        })
      const fetcher = createFetcher({
        baseURL: '',
        basePath: '',
        fetch: async () => new Response(cut(), { status }),
      })

      const result = await fetcher({ path: '/p', method: 'GET' })

      expect(result).toEqual({
        data: null,
        error: { status: 0, code: 'NETWORK_ERROR', message: 'terminated' },
      })
    },
  )

  it('names a request the caller stopped', async () => {
    const controller = new AbortController()
    const fetcher = createFetcher({
      baseURL: '',
      basePath: '',
      fetch: async () => {
        controller.abort()
        throw controller.signal.reason
      },
    })

    const options = { signal: controller.signal }
    const result = await fetcher({ path: '/p', method: 'GET', options })

    expect(result.error).toMatchObject({ status: 0, code: 'ABORTED' })
  })

  it('sends PUT, PATCH and DELETE requests with expected bodies', async () => {
    // Arrange
    const send = reply({ ok: true })
    const fetcher = createFetcher({ baseURL: '', basePath: '/api/auth', fetch: send })

    // Act
    await fetcher({ path: '/item', method: 'PUT', body: { a: 1 } })
    await fetcher({ path: '/item', method: 'PATCH', body: { b: 2 } })
    await fetcher({ path: '/item', method: 'DELETE', body: { id: '1' } })
    await fetcher({ path: '/item', method: 'DELETE' })

    // Assert
    expect(send.mock.calls.map(([, init]) => [init?.method, init?.body])).toEqual([
      ['PUT', '{"a":1}'],
      ['PATCH', '{"b":2}'],
      ['DELETE', '{"id":"1"}'],
      ['DELETE', undefined],
    ])
  })

  it('returns a typed error when a 200 response is not valid JSON', async () => {
    // Arrange
    const fetcher = createFetcher({
      baseURL: '',
      basePath: '',
      fetch: reply('<html>proxy page</html>', 200),
    })

    // Act
    const result = await fetcher({ path: '/p', method: 'GET' })

    // Assert
    expect(result.data).toBeNull()
    expect(result.error).toMatchObject({ status: 200, code: 'INVALID_RESPONSE' })
  })

  it('revives dates only in date fields', () => {
    // Arrange
    const iso = '2026-12-20T10:00:00.000Z'

    // Act
    const values = [
      reviveDate('createdAt', iso),
      reviveDate('expiresAt', iso),
      reviveDate('name', iso),
    ]

    // Assert
    expect(values[0]).toBeInstanceOf(Date)
    expect(values[1]).toBeInstanceOf(Date)
    expect(values[2]).toBe(iso)
  })
})

describe('redirect answers', () => {
  it('follows { url, redirect: true } with the given redirect', async () => {
    // Arrange
    const go = vi.fn()
    const body = { url: 'https://accounts.example/auth', redirect: true }
    const fetcher = createFetcher({ baseURL: '', basePath: '/a', fetch: reply(body), redirect: go })

    // Act
    const result = await fetcher({ path: '/sign-in/social', method: 'POST', body: {} })

    // Assert
    expect(go).toHaveBeenCalledWith('https://accounts.example/auth')
    expect(result.data).toEqual(body)
  })

  it('leaves answers without redirect: true alone', async () => {
    // Arrange
    const go = vi.fn()
    const send = reply({ url: 'https://accounts.example/auth', redirect: false })
    const fetcher = createFetcher({ baseURL: '', basePath: '/a', fetch: send, redirect: go })

    // Act
    await fetcher({ path: '/sign-in/social', method: 'POST', body: {} })

    // Assert
    expect(go).not.toHaveBeenCalled()
  })
})

describe('browserRedirect', () => {
  it('sets location.href for http(s) URLs only', () => {
    // Arrange
    const location = { href: 'https://app.test/' }
    vi.stubGlobal('location', location)

    // Act
    browserRedirect('javascript:alert(1)')
    const afterScript = location.href
    browserRedirect('https://accounts.example/auth')

    // Assert
    expect(afterScript).toBe('https://app.test/')
    expect(location.href).toBe('https://accounts.example/auth')
    vi.unstubAllGlobals()
  })

  it('does nothing outside a browser', () => {
    // Arrange
    const url = 'https://accounts.example/auth'

    // Act
    const run = () => browserRedirect(url)

    // Assert
    expect(run).not.toThrow()
  })
})
