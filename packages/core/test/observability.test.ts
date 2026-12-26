import { describe, expect, it, vi } from 'vitest'
import { emailAuth, PASSWORD, request, signUp } from './fixtures/email-auth'
import { fakeMeter, fakeTracer } from './telemetry-fakes'

describe('request ids', () => {
  it('echoes a safe incoming request id on the response', async () => {
    // Arrange
    const { auth } = emailAuth()
    const incoming = request('/ok')
    incoming.headers.set('x-request-id', 'lb-1234.abc')

    // Act
    const response = await auth.handler(incoming)

    // Assert
    expect(response.headers.get('x-request-id')).toBe('lb-1234.abc')
  })

  it('replaces an unsafe incoming id so logs cannot be forged', async () => {
    // Arrange
    const { auth } = emailAuth()
    const incoming = request('/ok')
    incoming.headers.set('x-request-id', 'a\tFAKE level=error')

    // Act
    const id = (await auth.handler(incoming)).headers.get('x-request-id')

    // Assert
    expect(id).toMatch(/^[A-Za-z0-9]{20}$/)
  })

  it('adds the request id to the log line of a failed request', async () => {
    // Arrange
    const log = vi.fn()
    const { auth, adapter } = emailAuth({ logger: { level: 'error', log } })
    vi.spyOn(adapter, 'findOne').mockRejectedValue(new Error('db down'))
    const incoming = request('/sign-in/email', { body: { email: 'a@b.co', password: PASSWORD } })

    // Act
    const response = await auth.handler(incoming)

    // Assert
    expect(response.status).toBe(500)
    const requestId = response.headers.get('x-request-id')
    expect(log).toHaveBeenCalledWith(
      'error',
      'Request failed',
      expect.objectContaining({ requestId }),
    )
  })

  it('refuses a request id header that is not a header name', () => {
    // Arrange, Act and Assert
    expect(() => emailAuth({ advanced: { requestIdHeader: 'x id\n' } })).toThrow(
      /advanced\.requestIdHeader/,
    )
  })
})

describe('telemetry', () => {
  it('traces each request by route and status, with no personal data', async () => {
    // Arrange
    const tracer = fakeTracer()
    const { auth } = emailAuth({ telemetry: { tracer, traceDatabase: false } })

    // Act
    await signUp(auth, 'mo@example.com')

    // Assert
    const span = tracer.spans.find((item) => item.name === 'authward POST /sign-up/email')
    expect(span).toMatchObject({
      ended: true,
      attributes: { 'http.route': '/sign-up/email', 'http.response.status_code': 200 },
    })
    expect(JSON.stringify(tracer.spans)).not.toContain('mo@example.com')
  })

  it('adds a span for each database call, naming only the operation and model', async () => {
    // Arrange
    const tracer = fakeTracer()
    const { auth } = emailAuth({ telemetry: { tracer } })

    // Act
    await signUp(auth, 'mo@example.com')

    // Assert
    const names = tracer.spans.map((span) => span.name)
    expect(names).toContain('authward db.create user')
    expect(tracer.spans.every((span) => span.ended)).toBe(true)
    expect(JSON.stringify(tracer.spans)).not.toContain('mo@example.com')
  })

  it('marks a failed database call as an error and still ends its span', async () => {
    // Arrange
    const tracer = fakeTracer()
    const { auth, adapter } = emailAuth({ telemetry: { tracer } })
    vi.spyOn(adapter, 'findOne').mockRejectedValue(new Error('db down'))

    // Act
    await auth.handler(request('/sign-in/email', { body: { email: 'a@b.co', password: 'x' } }))

    // Assert
    const failed = tracer.spans.find((span) => span.name === 'authward db.findOne user')
    expect(failed).toMatchObject({ status: 2, ended: true })
  })

  it('counts requests, request time and sign-in results', async () => {
    // Arrange
    const meter = fakeMeter()
    const { auth } = emailAuth({ telemetry: { meter } })
    await signUp(auth, 'mo@example.com')

    // Act
    await auth.handler(
      request('/sign-in/email', { body: { email: 'mo@example.com', password: 'wrong pass 1' } }),
    )

    // Assert
    const names = meter.values.map((value) => value.name)
    expect(names).toContain('authward.requests')
    expect(names).toContain('authward.request.duration')
    const signIn = meter.values.find((value) => value.name === 'authward.sign_ins')
    expect(signIn?.attributes).toMatchObject({ result: 'failed' })
  })
})

describe('GET /ready', () => {
  it('answers ready when the database responds', async () => {
    // Arrange
    const { auth } = emailAuth()

    // Act
    const response = await auth.handler(request('/ready'))

    // Assert
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'ready', checks: { database: 'ok' } })
  })

  it('answers 503 and names the failed check without the reason', async () => {
    // Arrange
    const warn = vi.fn()
    const { auth, adapter } = emailAuth({ logger: { log: warn } })
    vi.spyOn(adapter, 'findMany').mockRejectedValue(new Error('password=hunter2 refused'))

    // Act
    const response = await auth.handler(request('/ready'))

    // Assert
    expect(response.status).toBe(503)
    const body = await response.json()
    expect(body).toEqual({ status: 'unavailable', checks: { database: 'failed' } })
    expect(JSON.stringify(body)).not.toContain('hunter2')
  })
})
