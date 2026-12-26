import { expect, it } from 'vitest'
import { fromAuth0, parseNdjson } from '../src/sources/auth0'
import { fromSupabase } from '../src/sources/supabase'

it('handles incomplete Supabase exports without transferring anonymous accounts or duplicate identities', () => {
  const users = fromSupabase({
    users: [
      { id: 1, raw_user_meta_data: '{', created_at: new Date('invalid') },
      {
        id: 2,
        email: 'example@domain.test',
        raw_user_meta_data: JSON.stringify({ name: 'Display', picture: 'pic' }),
        email_confirmed_at: 'invalid',
      },
      { id: 3, raw_user_meta_data: 'null', created_at: new Date(0) },
      { id: 4, is_anonymous: true },
      { id: 5, deleted_at: '2025' },
    ],
    identities: [
      { user_id: 1, provider: 'google', identity_data: { sub: 'abc' } },
      { user_id: 1, provider: 'google', provider_id: 'abc' },
      { user_id: 1 },
      { provider: 'github' },
    ],
  })
  expect(users).toHaveLength(3)
  expect(users[0]?.accounts).toEqual([{ providerId: 'google', accountId: 'abc' }])
  expect(users[0]?.createdAt).toBeUndefined()
  expect(users[1]).toMatchObject({ emailVerified: false, image: 'pic', name: 'Display' })
  expect(users[2]?.createdAt).toEqual(new Date(0))
})

it('keeps unverified Auth0 imports unverified, skipping invalid rows and links', () => {
  const users = fromAuth0({
    users: [
      ...parseNdjson('null\n\n[]\n{"Id":"1"}'),
      {
        user_id: '2',
        email: 'user@example.test',
        created_at: 1700000000000,
        identities: [null, 1, { provider: 'github' }, { provider: 'github', user_id: '123' }],
      },
      { blocked: true },
    ],
  })
  expect(users).toHaveLength(3)
  expect(users[2]).toMatchObject({ ban: {} })
  expect(users[2]).not.toHaveProperty('id')
  expect(users[0]).toMatchObject({ id: '1', emailVerified: false, passwordHash: null })
  expect(users[1]?.accounts).toEqual([{ providerId: 'github', accountId: '123' }])
})
