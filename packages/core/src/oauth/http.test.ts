import { describe, expect, it } from 'vitest'
import { type FetchFn, fetchJson, fetchJsonValue } from './http'

const answer =
  (body: BodyInit | null, status = 200): FetchFn =>
  async () =>
    new Response(body, { status })

const URL = 'https://provider.example/token'

describe('fetchJson', () => {
  it('reads a JSON object and sends JSON accept headers', async () => {
    // Arrange
    let headers: Record<string, string> = {}
    const fetcher: FetchFn = async (_url, init) => {
      headers = init?.headers as Record<string, string>
      return new Response('{"ok":true}')
    }

    // Act
    const body = await fetchJson(fetcher, URL, { headers: { 'x-a': '1' } }, 'CODE')

    // Assert
    expect(body).toEqual({ ok: true })
    expect(headers).toEqual({ accept: 'application/json', 'x-a': '1' })
  })

  it.each([
    ['the request fails', (async () => Promise.reject(new Error('down'))) as FetchFn],
    ['the answer is not JSON', answer('<html>')],
    ['the provider answers an error', answer('{"error":"bad"}', 400)],
    ['the answer is not an object', answer('"text"')],
    ['the answer is an array', answer('[1,2]')],
  ])('throws the given code when %s', async (_name, fetcher) => {
    // Act and Assert
    await expect(fetchJson(fetcher, URL, {}, 'PROVIDER_ERROR')).rejects.toMatchObject({
      code: 'PROVIDER_ERROR',
    })
  })
})

describe('fetchJsonValue', () => {
  it('allows an array answer', async () => {
    // Act
    const body = await fetchJsonValue(answer('[{"email":"a@b.c"}]'), URL, {}, 'CODE')

    // Assert
    expect(body).toEqual([{ email: 'a@b.c' }])
  })
})
