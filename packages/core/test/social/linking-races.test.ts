import { afterEach, describe, expect, it } from 'vitest'
import { AuthwardError } from '../../src/domain/errors'
import { clearJwksCache } from '../../src/oauth/id-token'
import { google } from '../../src/social-providers'
import type { Row } from '../../src/storage/adapter'
import { sessionCookie, signUp } from '../fixtures/email-auth'
import { MockProvider } from '../fixtures/mock-provider'
import { callback, oauthAuth, signInWith, startSignIn } from '../fixtures/oauth-auth'
import { PROVIDER_CASES } from '../fixtures/provider-cases'

afterEach(() => clearJwksCache())

const ada = { sub: 'g-1', email: 'ada@example.com', emailVerified: true, name: 'Ada' }

function setup() {
  const routes = PROVIDER_CASES.find((item) => item.id === 'google')?.routes
  if (!routes) throw new Error('no google case')
  const mock = new MockProvider(routes)
  const provider = google({ clientId: mock.clientId, clientSecret: mock.clientSecret })
  const result = oauthAuth([provider], mock, { accountLinking: { trustedProviders: ['google'] } })
  /** Makes the next insert into `table` lose to a request that saved `rows` just before it. */
  const loseTo = (table: string, rows: Record<string, Row>) => {
    const { create } = result.adapter
    result.adapter.create = async (args) => {
      if (args.model !== table) return create(args)
      result.adapter.create = create
      for (const [model, data] of Object.entries(rows)) await create({ model, data })
      throw new AuthwardError('CONFLICT')
    }
  }
  return { mock, loseTo, ...result }
}

const account = (userId: string): Row => ({
  id: 'winner-account',
  userId,
  providerId: 'google',
  accountId: ada.sub,
})
const errorOf = (response: Response) =>
  new URL(response.headers.get('location') ?? '', 'http://x').searchParams.get('error')

describe('two provider callbacks at once', () => {
  it('signs both in to the one new user', async () => {
    // Arrange
    const { auth, adapter, mock, loseTo } = setup()
    const user = { id: 'winner', name: 'Ada', email: ada.email, emailVerified: true }
    loseTo('user', { user, account: account('winner') })

    // Act
    const { response } = await signInWith(auth, mock, ada, { provider: 'google' })

    // Assert
    expect(errorOf(response)).toBeNull()
    expect(adapter.tables.user).toHaveLength(1)
    expect(adapter.tables.account).toHaveLength(1)
    expect(adapter.tables.session?.[0]?.userId).toBe('winner')
  })

  it.each([
    ['the same user', 'self', null],
    ['someone else', 'other', 'account_already_linked'],
  ])('links once when %s linked it first', async (_name, who, expected) => {
    // Arrange
    const { auth, adapter, mock, loseTo } = setup()
    const cookie = sessionCookie((await signUp(auth)).response)
    const own = String(adapter.tables.user?.[0]?.id)
    loseTo('account', { account: account(who === 'self' ? own : 'other') })

    // Act
    const start = await startSignIn(auth, { link: true, provider: 'google' }, cookie)
    const back = await mock.approve(start.data.url, ada)
    const response = await callback(auth, back, `${start.stateCookie}; ${cookie}`)

    // Assert
    expect(errorOf(response)).toBe(expected)
    expect(adapter.tables.account?.filter((row) => row.providerId === 'google')).toHaveLength(1)
  })
})

describe('a database that ignores accents and letter case', () => {
  it('never joins or signs in to an account that only looks the same', async () => {
    // Arrange: MySQL's default collation finds ada@example.com for adá@example.com.
    const { auth, adapter, mock } = setup()
    await signUp(auth)
    for (const user of adapter.tables.user ?? []) user.emailVerified = true
    const { findOne } = adapter
    const loose = (value: unknown) =>
      typeof value === 'string'
        ? value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
        : value
    adapter.findOne = async (args) => {
      if (args.model !== 'user' && args.model !== 'account') return findOne(args)
      const row = (adapter.tables[args.model] ?? []).find((candidate) =>
        args.where.every((clause) => loose(candidate[clause.field]) === loose(clause.value)),
      )
      return row ? { ...row } : null
    }

    // Act
    const user = { ...ada, email: 'adá@example.com' }
    const { response } = await signInWith(auth, mock, user, { provider: 'google' })

    // Assert
    expect(errorOf(response)).toBeNull()
    expect(adapter.tables.user?.map((row) => row.email)).toEqual([
      'ada@example.com',
      'adá@example.com',
    ])
    expect(adapter.tables.session?.at(-1)?.userId).toBe(adapter.tables.user?.[1]?.id)
  })
})
