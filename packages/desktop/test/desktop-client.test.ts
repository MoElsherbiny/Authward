import { describe, expect, it } from 'vitest'
import { loopbackReceiver } from '../src/electron'
import { createDesktopClient, memoryTokens } from '../src/index'
import { BASE, desktopAuth } from './harness'

function setup(open?: (url: string) => Promise<void>) {
  const server = desktopAuth()
  const tokens = memoryTokens()
  const opened: string[] = []
  const fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
    server.auth.handler(new Request(input, init))) as typeof globalThis.fetch
  /** Follows the sign-in, then calls the app only when it ended on the app's own link. */
  const browse = async (start: string): Promise<void> => {
    const back = await server.walk(start)
    if (back.startsWith('http://127.0.0.1:')) await globalThis.fetch(back)
  }
  const openExternal = (url: string): void => {
    opened.push(url)
    void (open ?? browse)(url)
  }
  const client = createDesktopClient({
    baseURL: BASE,
    tokens,
    fetch,
    receiver: loopbackReceiver({ timeout: 2 }),
    openExternal,
  })
  return { client, tokens, opened }
}

describe('createDesktopClient against a real server', () => {
  it('signs in through the system browser and a loopback link, then stays signed in', async () => {
    // Arrange
    const { client, tokens, opened } = setup()

    // Act
    const result = await client.desktop.signInSocial('github')
    const session = await client.$fetch<{ user: { email: string } } | null>({
      path: '/get-session',
      method: 'GET',
    })

    // Assert
    expect(result.error).toBeNull()
    expect(await tokens.get()).not.toBeNull()
    expect(session.data?.user.email).toBe('ada@example.com')
    const started = new URL(opened[0] ?? '')
    expect(started.searchParams.get('callback')).toMatch(
      /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback\//,
    )
    expect(started.searchParams.has('verifier')).toBe(false)
    client.desktop.dispose()
  })

  it('links a provider to the signed-in app user through the same browser', async () => {
    // Arrange
    const { client } = setup()
    await client.desktop.signInSocial('github')

    // Act
    const linked = await client.desktop.linkSocial('github')
    const sso = await client.desktop.signInSso('ada@acme.com')

    // Assert
    expect(linked).toEqual({ data: { status: true }, error: null })
    expect(sso.error).not.toBeNull()
  })

  it('reports a cancel when the browser never comes back', async () => {
    // Arrange
    const { client, tokens } = setup(async () => {})

    // Act
    const result = await client.desktop.signInSocial('github')

    // Assert
    expect(result.data).toBeNull()
    expect(result.error).not.toBeNull()
    expect(await tokens.get()).toBeNull()
  })

  it('says what is missing when no receiver or browser is set', async () => {
    // Arrange
    const client = createDesktopClient({ baseURL: BASE, tokens: memoryTokens() })

    // Act
    const result = await client.desktop.signInSocial('github')

    // Assert
    expect(result.error?.code).toBe('NOT_CONFIGURED')
    expect((client as unknown as Record<string, unknown>).expo).toBeUndefined()
  })

  it('invalidates an in-flight signed-out session fetch after sign-in completes', async () => {
    const server = desktopAuth()
    const tokens = memoryTokens()
    let releaseStale: (() => void) | undefined
    const staleGate = new Promise<void>((resolve) => {
      releaseStale = resolve
    })
    let getSessionCalls = 0
    const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      if (new URL(request.url).pathname.endsWith('/get-session')) {
        getSessionCalls += 1
        if (getSessionCalls === 1) {
          await staleGate
          return new Response('null', {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
      }
      return server.auth.handler(request)
    }) as typeof globalThis.fetch

    const client = createDesktopClient({
      baseURL: BASE,
      tokens,
      fetch,
      receiver: loopbackReceiver({ timeout: 2 }),
      openExternal: (url) => {
        void server.walk(url).then((back) => {
          if (back.startsWith('http://127.0.0.1:')) void globalThis.fetch(back)
        })
      },
    })

    // Start an initial signed-out session fetch before signing in
    const unsubscribe = client.$session.subscribe(() => {})
    const signInPromise = client.desktop.signInSocial('github')
    // Release the stale signed-out GET once the sign-in has stored the token
    await expect.poll(async () => (await tokens.get()) !== null).toBe(true)
    releaseStale?.()
    const result = await signInPromise
    // Let the stale GET settle too and verify it did not overwrite the signed-in session
    await Promise.resolve()

    expect(result.error).toBeNull()
    expect(getSessionCalls).toBeGreaterThanOrEqual(2)
    expect((client.$session.get().data as { user?: { email?: string } } | null)?.user?.email).toBe(
      'ada@example.com',
    )
    unsubscribe()
    client.desktop.dispose()
  })
})
