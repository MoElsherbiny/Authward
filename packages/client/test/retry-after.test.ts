import { describe, expect, it } from 'vitest'
import { createFetcher } from '../src/fetcher'

const answer = (headers: HeadersInit) =>
  createFetcher({
    baseURL: 'https://a.test',
    basePath: '/api/auth',
    fetch: async () =>
      new Response('{"code":"TOO_MANY_REQUESTS","message":"x"}', { status: 429, headers }),
  })<unknown>({ path: '/sign-in/email', method: 'POST' })

describe('a rate-limited answer', () => {
  it('carries the seconds to wait', async () => {
    // Act
    const { error } = await answer({ 'retry-after': '900' })
    // Assert
    expect(error).toMatchObject({ code: 'TOO_MANY_REQUESTS', retryAfter: 900 })
  })

  it('leaves the wait out when the header is missing or is not a number', async () => {
    // Act
    const missing = await answer({})
    const date = await answer({ 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' })
    // Assert
    expect(missing.error).not.toHaveProperty('retryAfter')
    expect(date.error).not.toHaveProperty('retryAfter')
  })
})
