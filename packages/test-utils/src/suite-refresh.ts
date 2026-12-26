import { expect, it, vi } from 'vitest'
import { type Client, cookiesOf } from './suite-client'

type WithApp = (run: (api: Client) => Promise<void>) => Promise<void>

const DAY = 86_400_000

const renewed = (response: Response): boolean =>
  response.headers
    .getSetCookie()
    .some((line) => line.includes('session_token=') && !/max-age=0/i.test(line))

/**
 * Checks that a page which reads the session either sends the renewed cookie or leaves the
 * session as it was. Extending it silently would sign an active user out early.
 */
export function refreshTests(
  withApp: WithApp,
  protectedPath: string,
  extendsSession: boolean,
  password: string,
): void {
  it(
    extendsSession
      ? 'sends the new cookie when a page read extends the session'
      : 'does not extend the session on a page read that cannot set cookies',
    () =>
      withApp(async (api) => {
        vi.useFakeTimers({ toFake: ['Date'], now: Date.now() })
        try {
          const user = { email: 'renewal@example.com', password, name: 'Ada' }
          const cookie = cookiesOf(await api.post('/sign-up/email', user))
          vi.setSystemTime(Date.now() + DAY + 60_000)

          const page = await api.page(protectedPath, cookie)
          const after = await api.get('/get-session', cookie)

          expect(page.status).toBe(200)
          expect([renewed(page), renewed(after)]).toEqual([extendsSession, !extendsSession])
        } finally {
          vi.useRealTimers()
        }
      }),
  )
}
