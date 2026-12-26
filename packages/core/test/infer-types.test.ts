import { describe, expect, expectTypeOf, it } from 'vitest'
import { createAuth } from '../src/create-auth'
import type { User } from '../src/domain/models'
import type { AuthPlugin } from '../src/plugins/types'
import { emailAuth, PASSWORD } from './fixtures/email-auth'
import { fakeAdapter, TEST_SECRET } from './fixtures/fake-adapter'

const loyalty: AuthPlugin<
  Record<never, never>,
  { user: { points: number }; session: { device: string | null }; input: { referrer?: string } }
> = {
  id: 'loyalty',
  schema: {
    user: {
      fields: {
        points: { type: 'number', defaultValue: 0 },
        referrer: { type: 'string', required: false, input: true, returned: false },
      },
    },
    session: { fields: { device: { type: 'string', required: false } } },
  },
}
const plain: AuthPlugin = { id: 'plain' }

function makeAuth() {
  return createAuth({
    secret: TEST_SECRET,
    database: fakeAdapter(),
    emailAndPassword: { enabled: true },
    plugins: [loyalty, plain],
    user: {
      additionalFields: {
        company: { type: 'string' },
        seats: { type: 'number', required: false },
        plan: { type: 'string', defaultValue: 'free' },
        joinedOn: { type: 'date', required: false },
        internalNote: { type: 'string', required: false, returned: false, input: false },
      },
    },
    session: { additionalFields: { region: { type: 'string', required: false } } },
  })
}
type TestAuth = ReturnType<typeof makeAuth>
type SessionResult = Awaited<ReturnType<TestAuth['api']['getSession']>>
type SignedIn = NonNullable<SessionResult>

describe('types of extra fields', () => {
  it('types additional and plugin fields on the session', () => {
    expectTypeOf<SignedIn['user']['company']>().toEqualTypeOf<string>()
    expectTypeOf<SignedIn['user']['seats']>().toEqualTypeOf<number | null>()
    expectTypeOf<SignedIn['user']['joinedOn']>().toEqualTypeOf<Date | null>()
    expectTypeOf<SignedIn['user']['points']>().toEqualTypeOf<number>()
    expectTypeOf<SignedIn['session']['region']>().toEqualTypeOf<string | null>()
    expectTypeOf<SignedIn['session']['device']>().toEqualTypeOf<string | null>()
    expectTypeOf<SignedIn['user']['email']>().toEqualTypeOf<string>()
  })

  it('refuses misspelled and hidden fields', () => {
    expectTypeOf<SignedIn['user']>().not.toHaveProperty('emial')
    expectTypeOf<SignedIn['user']>().not.toHaveProperty('internalNote')
    expectTypeOf<SignedIn['session']>().not.toHaveProperty('tokenHash')
  })

  it('exposes the same types under $Infer', () => {
    expectTypeOf<TestAuth['$Infer']['User']>().toEqualTypeOf<SignedIn['user']>()
    expectTypeOf<TestAuth['$Infer']['Session']>().toEqualTypeOf<SignedIn['session']>()
    expect(makeAuth().$Infer).toEqual({})
  })

  it('types the user in every endpoint that returns one', () => {
    type SignUp = Awaited<ReturnType<TestAuth['api']['signUpEmail']>>
    type List = Awaited<ReturnType<TestAuth['api']['listSessions']>>
    expectTypeOf<NonNullable<SignUp['user']>>().toEqualTypeOf<SignedIn['user']>()
    expectTypeOf<List[number]>().toEqualTypeOf<SignedIn['session']>()
  })

  it('types the sign-up and update bodies', () => {
    type Body = Parameters<TestAuth['api']['signUpEmail']>[0]['body']
    type Update = Parameters<TestAuth['api']['updateUser']>[0]['body']
    expectTypeOf<Body['company']>().toEqualTypeOf<string>()
    expectTypeOf<Body['plan']>().toEqualTypeOf<string | null | undefined>()
    expectTypeOf<Body['referrer']>().toEqualTypeOf<string | undefined>()
    expectTypeOf<Body>().not.toHaveProperty('internalNote')
    expectTypeOf<Update['company']>().toEqualTypeOf<string | undefined>()
    const typeOnly = (auth: TestAuth) =>
      // @ts-expect-error company is required
      auth.api.signUpEmail({ body: { name: 'Ada', email: 'a@example.com', password: PASSWORD } })
    expectTypeOf(typeOnly).toBeFunction()
  })

  it('gives plain users without extra fields', () => {
    const bare = createAuth({ secret: TEST_SECRET, database: fakeAdapter() })
    expectTypeOf<(typeof bare)['$Infer']['User']>().toEqualTypeOf<{ [K in keyof User]: User[K] }>()
  })

  it('stores and returns what the types promise', async () => {
    const { auth } = emailAuth({
      plugins: [loyalty],
      user: { additionalFields: { joinedOn: { type: 'date', required: false } } },
    })
    const joinedOn = new Date('2026-01-02T00:00:00Z')
    const body = { name: 'Ada', email: 'ada@example.com', password: PASSWORD, joinedOn }

    const result = await auth.api.signUpEmail({ body })

    expect(result.user).toMatchObject({ points: 0, joinedOn })
  })
})
