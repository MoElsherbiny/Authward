import { type AuthClient, createAuthClient } from '@authward/client'

export const USER = { id: 'u1', email: 'ada@example.com' }

export type FakeMode = 'signed-in' | 'signed-out' | 'down'

/** A real client over a fake server that answers `/get-session`. */
export function fakeClient(mode: FakeMode, seen: string[] = []): AuthClient<unknown> {
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    seen.push(request.headers.get('cookie') ?? '')
    if (mode === 'down') throw new TypeError('network down')
    const body = mode === 'signed-in' ? { user: USER, session: { id: 's1' } } : null
    return Response.json(body)
  }
  return createAuthClient({ baseURL: 'https://app.example', fetch, refetchOnFocus: false })
}

/**
 * The page request Angular's server renderer provides. Browser `Request` objects drop a
 * `Cookie` header, so this builds the same shape the server gives.
 */
export function pageRequest(cookie: string): Request {
  const headers = new Headers()
  headers.set('cookie', cookie)
  return { url: 'https://app.example/account', headers } as unknown as Request
}
