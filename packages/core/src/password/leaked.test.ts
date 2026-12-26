import { describe, expect, it } from 'vitest'
import { isPasswordLeaked } from './leaked'

// SHA-1 of "password" is 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8.
const SUFFIX = '1E4C9B93F3F0682250B6CF8331B7EE68FD8'

function fakeFetch(body: string, status = 200) {
  const calls: { url: string; init: RequestInit | undefined }[] = []
  const fetcher = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    return new Response(body, { status })
  }) as typeof fetch
  return { fetcher, calls }
}

describe('isPasswordLeaked', () => {
  it('sends only the hash prefix, with padding, and finds a leaked password', async () => {
    // Arrange
    const { fetcher, calls } = fakeFetch(
      `0000000000000000000000000000000000A:0\r\n${SUFFIX}:3861493`,
    )

    // Act
    const leaked = await isPasswordLeaked('password', { fetch: fetcher })

    // Assert
    expect(leaked).toBe(true)
    expect(calls[0]?.url).toBe('https://api.pwnedpasswords.com/range/5BAA6')
    expect(new Headers(calls[0]?.init?.headers).get('add-padding')).toBe('true')
  })

  it('ignores padding rows with a count of 0', async () => {
    // Arrange
    const { fetcher } = fakeFetch(`${SUFFIX}:0`)

    // Act
    const leaked = await isPasswordLeaked('password', { fetch: fetcher })

    // Assert
    expect(leaked).toBe(false)
  })

  it('returns null when the service fails', async () => {
    // Arrange
    const { fetcher } = fakeFetch('', 503)
    const throwing = (async () => {
      throw new Error('offline')
    }) as typeof fetch

    // Act
    const failed = await isPasswordLeaked('password', { fetch: fetcher })
    const offline = await isPasswordLeaked('password', { fetch: throwing })

    // Assert
    expect(failed).toBeNull()
    expect(offline).toBeNull()
  })
})
