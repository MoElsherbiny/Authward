import { describe, expect, it, vi } from 'vitest'
import { createAuth } from '../src/create-auth'
import { AuthwardError } from '../src/domain/errors'
import { fakeAdapter, TEST_SECRET } from './fixtures/fake-adapter'
import { testPlugin } from './fixtures/test-plugin'

function makeAuth(onInit?: () => void, log = vi.fn()) {
  return createAuth({
    secret: TEST_SECRET,
    database: fakeAdapter(),
    plugins: [testPlugin(onInit)],
    logger: { log },
  })
}

const url = (path: string) => `https://app.test/api/auth${path}`

describe('createAuth: HTTP and auth.api agree', () => {
  it('answers the health check the same way on both', async () => {
    // Arrange
    const auth = makeAuth()

    // Act
    const http = await auth.handler(new Request(url('/ok')))
    const api = await auth.api.ok()

    // Assert
    expect(http.status).toBe(200)
    expect(await http.json()).toEqual(api)
    expect(api).toEqual({ ok: true })
  })

  it('runs a plugin endpoint with a validated body on both', async () => {
    // Arrange
    const auth = makeAuth()
    const request = new Request(url('/test/greet'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Ada' }),
    })

    // Act
    const http = await (await auth.handler(request)).json()
    const api = await auth.api.greet({ body: { name: 'Ada' } })

    // Assert
    expect(http).toEqual(api)
    expect(api.greeting).toBe('Hello Ada')
  })

  it('returns the same validation error on both', async () => {
    // Arrange
    const auth = makeAuth()
    const request = new Request(url('/test/greet'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '' }),
    })

    // Act
    const http = await auth.handler(request)
    const thrown = await auth.api.greet({ body: { name: '' } }).catch((error: unknown) => error)

    // Assert
    expect(http.status).toBe(400)
    expect(thrown).toBeInstanceOf(AuthwardError)
    expect(await http.json()).toEqual((thrown as AuthwardError).toJSON())
    expect((thrown as AuthwardError).issues?.[0]?.path).toEqual(['body', 'name'])
  })

  it('passes path parameters and the query on both', async () => {
    // Arrange
    const auth = makeAuth()

    // Act
    const http = await (await auth.handler(new Request(url('/test/items/42?full=yes')))).json()
    const api = await auth.api.item({ params: { id: '42' }, query: { full: 'yes' } })

    // Assert
    expect(http).toEqual({ id: '42', full: true })
    expect(api).toEqual(http)
  })

  it('gives a Response from auth.api when asResponse is true', async () => {
    // Arrange
    const auth = makeAuth()

    // Act
    const response = await auth.api.cookie({ asResponse: true })
    const failed = await auth.api.forbidden({ asResponse: true })

    // Assert
    expect(response.headers.getSetCookie()).toEqual(['a=1; Path=/', 'b=2; Path=/'])
    expect(response.headers.get('x-test')).toBe('yes')
    expect(failed.status).toBe(403)
  })

  it('keeps server-only endpoints off HTTP but on auth.api', async () => {
    // Arrange
    const auth = makeAuth()

    // Act
    const http = await auth.handler(new Request(url('/test/internal')))
    const api = await auth.api.internal()

    // Assert
    expect(http.status).toBe(404)
    expect(api).toEqual({ internal: true })
  })
})

describe('createAuth: handler', () => {
  it('sends redirects with a Location header', async () => {
    // Act
    const response = await makeAuth().handler(new Request(url('/test/away')))

    // Assert
    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toBe('https://app.test/next')
  })

  it('answers 404 outside the base path and 405 with Allow for a wrong method', async () => {
    // Arrange
    const auth = makeAuth()

    // Act
    const outside = await auth.handler(new Request('https://app.test/other/ok'))
    const missing = await auth.handler(new Request(url('/nothing')))
    const wrong = await auth.handler(new Request(url('/ok'), { method: 'DELETE' }))

    // Assert
    expect(outside.status).toBe(404)
    expect(missing.status).toBe(404)
    expect(wrong.status).toBe(405)
    expect(wrong.headers.get('allow')).toBe('GET')
  })

  it('hides unexpected errors, logs them redacted and answers 500', async () => {
    // Arrange
    const log = vi.fn()
    const auth = makeAuth(undefined, log)

    // Act
    const response = await auth.handler(new Request(url('/test/broken')))
    const body = await response.json()

    // Assert
    expect(response.status).toBe(500)
    expect(body.code).toBe('INTERNAL_ERROR')
    expect(JSON.stringify(body)).not.toContain('secret database detail')
    expect(log).toHaveBeenCalledWith('error', 'Request failed', expect.anything())
  })

  it('logs a failed access check with its route', async () => {
    // Arrange
    const log = vi.fn()
    const auth = makeAuth(undefined, log)

    // Act
    const response = await auth.handler(new Request(url('/test/forbidden')))

    // Assert
    expect(response.status).toBe(403)
    expect(log).toHaveBeenCalledWith(
      'warn',
      'Access denied',
      expect.objectContaining({ path: '/test/forbidden', error: 'FORBIDDEN' }),
    )
  })

  it('throws INTERNAL_ERROR from auth.api for unexpected errors', async () => {
    // Act
    const thrown = await makeAuth()
      .api.broken()
      .catch((error: unknown) => error)

    // Assert
    expect((thrown as AuthwardError).code).toBe('INTERNAL_ERROR')
  })
})

describe('createAuth: set-up', () => {
  it('fails at start-up with a message naming the option', () => {
    // Act
    const act = () => createAuth({ secret: 'short', database: fakeAdapter() })

    // Assert
    expect(act).toThrow(/"secret"/)
  })

  it('rejects an unknown model in the models option', () => {
    // Act
    const act = () =>
      createAuth({ secret: TEST_SECRET, database: fakeAdapter(), models: { nothing: {} } })

    // Assert
    expect(act).toThrow(/"models.nothing"/)
  })

  it('merges plugin fields and custom table names into the schema', () => {
    // Act
    const auth = createAuth({
      secret: TEST_SECRET,
      database: fakeAdapter(),
      plugins: [testPlugin()],
      models: { user: { modelName: 'users' } },
    })

    // Assert
    expect(auth.schema.user?.modelName).toBe('users')
    expect(auth.schema.user?.fields.nickname).toEqual({
      type: 'string',
      required: false,
      input: false,
    })
  })

  it('runs plugin init once before the first request', async () => {
    // Arrange
    const onInit = vi.fn()
    const auth = makeAuth(onInit)

    // Act
    await auth.api.ok()
    await auth.handler(new Request(url('/ok')))
    const context = await auth.$context

    // Assert
    expect(onInit).toHaveBeenCalledOnce()
    expect(context.basePath).toBe('/api/auth')
  })
})
