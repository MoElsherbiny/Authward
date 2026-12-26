import { describe, expect, it } from 'vitest'
import { headersForError } from './error-headers'

const set = (...lines: string[]): Headers => {
  const headers = new Headers({ 'x-other': '1' })
  for (const line of lines) headers.append('set-cookie', line)
  return headers
}

describe('headersForError', () => {
  it('keeps deleted cookies, such as the challenge cookie of a locked sign-in', () => {
    const result = headersForError(new Headers(), set('pending=; Max-Age=0; Path=/'))
    expect(result.getSetCookie()).toEqual(['pending=; Max-Age=0; Path=/'])
    expect(result.has('x-other')).toBe(false)
  })

  it('keeps the same session with a new expiry, also when it was signed with an older secret', () => {
    const request = new Headers({ cookie: 's=token.oldsignature' })
    const line = 's=token.newsignature; Max-Age=60; Path=/'
    expect(headersForError(request, set(line)).getSetCookie()).toEqual([line])
  })

  it.each(['s=other.signature', 'x=token.signature', ''])(
    'drops a new session when the request carried %j',
    (cookie) => {
      const request = new Headers({ cookie })
      expect(headersForError(request, set('s=token.signature; Max-Age=60')).getSetCookie()).toEqual(
        [],
      )
    },
  )

  it('returns a bearer token only to the client that sent it', () => {
    const headers = new Headers({ 'set-auth-token': 'token.b' })
    const own = new Headers({ authorization: 'Bearer token.a' })
    const other = new Headers({ authorization: 'Bearer else.a' })
    expect(headersForError(own, headers).get('set-auth-token')).toBe('token.b')
    expect(headersForError(other, headers).get('set-auth-token')).toBeNull()
    expect(headersForError(new Headers(), headers).get('set-auth-token')).toBeNull()
  })
})
