import { H3 } from 'h3'
import { createApp, createRouter, defineEventHandler, toWebHandler } from 'h3-v1'
import { afterEach, expect, it, vi } from 'vitest'
import { authContext } from '../src'
import { makeServer, PASSWORD } from './server'

afterEach(() => {
  vi.useRealTimers()
})

type Auth = ReturnType<typeof makeServer>
const grace = { email: 'grace@example.com', password: PASSWORD, name: 'Grace' }

const apps: [string, (auth: Auth, route: () => Promise<Response>) => (r: Request) => unknown][] = [
  [
    'h3 2',
    (auth, route) => {
      const app = new H3().use(authContext(auth)).get('/switch', route)
      return (request) => app.fetch(request)
    },
  ],
  [
    'h3 1',
    (auth, route) => {
      const router = createRouter().get('/switch', defineEventHandler(route))
      return toWebHandler(
        createApp()
          .use(defineEventHandler(authContext(auth)))
          .use(router),
      )
    },
  ],
]

it.each(apps)('%s: a sign-in by the route wins over the renewed session', async (_name, make) => {
  const auth = makeServer()
  await auth.api.signUpEmail({ body: grace })
  vi.useFakeTimers({ toFake: ['Date'] })
  const { headers } = await auth.api.signUpEmail({
    body: { ...grace, email: 'ada@example.com' },
    returnHeaders: true,
  })
  const cookie = headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')
  vi.setSystemTime(Date.now() + 90_000_000)
  const fetch = make(auth, () => auth.api.signInEmail({ body: grace, asResponse: true }))

  const response = (await fetch(
    new Request('http://app.test/switch', { headers: { cookie } }),
  )) as Response

  const lines = response.headers.getSetCookie().filter((line) => line.includes('session_token='))
  const last = String(lines.at(-1)?.split(';')[0])
  const session = await auth.api.getSession({ headers: { cookie: last } })
  expect(session?.user.email).toBe('grace@example.com')
})
