import { Elysia } from 'elysia'
import { expect, it, vi } from 'vitest'
import { sessionResolver } from '../src'
import { makeServer, PASSWORD } from './server'

it('lets a sign-in by the route win over the renewed session', async () => {
  const auth = makeServer()
  const signUp = async (email: string) => {
    const body = { email, password: PASSWORD, name: 'Ada' }
    const { headers } = await auth.api.signUpEmail({ body, returnHeaders: true })
    return headers.getSetCookie().map((line) => line.split(';')[0])
  }
  await signUp('grace@example.com')
  vi.useFakeTimers({ toFake: ['Date'] })
  const cookie = (await signUp('ada@example.com')).join('; ')
  vi.setSystemTime(Date.now() + 90_000_000)
  const app = new Elysia().resolve(sessionResolver(auth)).get('/switch', () =>
    auth.api.signInEmail({
      body: { email: 'grace@example.com', password: PASSWORD },
      asResponse: true,
    }),
  )

  const response = await app.handle(new Request('http://app.test/switch', { headers: { cookie } }))
  vi.useRealTimers()

  const last = response.headers.getSetCookie().filter((line) => line.includes('session_token='))
  const session = await auth.api.getSession({
    headers: { cookie: String(last.at(-1)?.split(';')[0]) },
  })
  expect(session?.user.email).toBe('grace@example.com')
})
