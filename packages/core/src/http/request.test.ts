import { describe, expect, it } from 'vitest'
import { AuthwardError } from '../domain/errors'
import { parseBody, searchParamsToObject } from './request'

function post(body: BodyInit | null, type?: string, extra: Record<string, string> = {}): Request {
  const headers: Record<string, string> = { ...extra }
  if (type) headers['content-type'] = type
  return new Request('https://app.test/api/auth/x', { method: 'POST', body, headers })
}

async function errorCode(promise: Promise<unknown>): Promise<string> {
  const error = await promise.catch((caught: unknown) => caught)
  expect(error).toBeInstanceOf(AuthwardError)
  return (error as AuthwardError).code
}

describe('parseBody', () => {
  it('parses JSON', async () => {
    // Act
    const body = await parseBody(post('{"a":1}', 'application/json; charset=utf-8'), 100)

    // Assert
    expect(body).toEqual({ a: 1 })
  })

  it('parses URL-encoded forms', async () => {
    // Act
    const body = await parseBody(post('a=1&b=2&b=3', 'application/x-www-form-urlencoded'), 100)

    // Assert
    expect(body).toEqual({ a: '1', b: ['2', '3'] })
  })

  it('treats an empty body as undefined', async () => {
    // Act
    const body = await parseBody(post(null), 100)

    // Assert
    expect(body).toBeUndefined()
  })

  it('rejects broken JSON with BAD_REQUEST', async () => {
    // Act
    const code = await errorCode(parseBody(post('{oops', 'application/json'), 100))

    // Assert
    expect(code).toBe('BAD_REQUEST')
  })

  it('rejects other content types with UNSUPPORTED_MEDIA_TYPE', async () => {
    // Act
    const code = await errorCode(parseBody(post('<a/>', 'text/xml'), 100))

    // Assert
    expect(code).toBe('UNSUPPORTED_MEDIA_TYPE')
  })

  it('rejects a body over the limit while reading it', async () => {
    // Act
    const code = await errorCode(parseBody(post('x'.repeat(101), 'application/json'), 100))

    // Assert
    expect(code).toBe('PAYLOAD_TOO_LARGE')
  })

  it('rejects a declared content length over the limit before reading', async () => {
    // Arrange
    const request = new Request('https://app.test/x', {
      method: 'POST',
      body: '{}',
      headers: { 'content-type': 'application/json', 'content-length': '5000' },
    })

    // Act
    const code = await errorCode(parseBody(request, 100))

    // Assert
    expect(code).toBe('PAYLOAD_TOO_LARGE')
  })
})

describe('searchParamsToObject', () => {
  it('keeps single values as strings and repeats as arrays', () => {
    // Act
    const query = searchParamsToObject(new URLSearchParams('a=1&b=2&b=3&c='))

    // Assert
    expect(query).toEqual({ a: '1', b: ['2', '3'], c: '' })
  })
  it('cannot be used to change an object prototype', () => {
    // Act
    const query = searchParamsToObject(new URLSearchParams('__proto__=a&__proto__=b&constructor=x'))

    // Assert
    expect(Object.getPrototypeOf(query)).toBeNull()
    expect(Object.getOwnPropertyDescriptor(query, '__proto__')?.value).toEqual(['a', 'b'])
    expect(Object.getOwnPropertyDescriptor(query, 'constructor')?.value).toBe('x')
  })
})
