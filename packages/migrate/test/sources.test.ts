import * as social from '@authward/core/social-providers'
import { describe, expect, it } from 'vitest'
import {
  fromAuth0,
  fromAuthJs,
  fromClerk,
  fromSupabase,
  mapProvider,
  parseCsv,
  parseNdjson,
} from '../src'

const BCRYPT = '$2b$04$9ZzO6/pew4UbzoQS3rvyS.A8gZyeqrVKjsgZ2penFuasL.ajrASgu'

describe('source mappers', () => {
  it('reads Clerk CSV with quoted cells and passes every digest on for the importer to check', () => {
    // Arrange
    const csv = [
      'id,first_name,last_name,primary_email_address,verified_email_addresses,password_digest,password_hasher',
      `user_1,"Grace, Dr.",Hopper,grace@example.com,grace@example.com,${BCRYPT},bcrypt`,
      'user_2,,,"x@example.com",,abc,argon2',
      '',
    ].join('\r\n')

    // Act
    const users = fromClerk({ csv: parseCsv(csv) })

    // Assert
    expect(users).toHaveLength(2)
    expect(users[0]).toMatchObject({
      id: 'user_1',
      name: 'Grace, Dr. Hopper',
      emailVerified: true,
      passwordHash: BCRYPT,
    })
    expect(users[1]).toMatchObject({ name: 'x', emailVerified: false, passwordHash: 'abc' })
  })

  it('reads doubled quotes and line breaks inside CSV cells', () => {
    // Act
    const rows = parseCsv('a,b\n"say ""hi""","two\nlines"\n')

    // Assert
    expect(rows).toEqual([{ a: 'say "hi"', b: 'two\nlines' }])
  })

  it('maps Auth0 users, joins the hash export by email and marks blocked users as banned', () => {
    // Arrange
    const users = parseNdjson(
      [
        '{"user_id":"auth0|1","email":"Kim@example.com","email_verified":true,"identities":[{"provider":"auth0","user_id":"1"},{"provider":"google-oauth2","user_id":"g7"}]}',
        'not json',
        '{"user_id":"auth0|2","email":"blocked@example.com","blocked":true}',
      ].join('\n'),
    )

    // Act
    const mapped = fromAuth0({
      users,
      passwordHashes: [{ email: 'kim@example.com', email_verified: true, passwordHash: BCRYPT }],
    })

    // Assert
    expect(mapped.map((user) => user.ban)).toEqual([undefined, {}])
    expect(mapped[0]).toMatchObject({
      id: 'auth0|1',
      passwordHash: BCRYPT,
      accounts: [{ providerId: 'google', accountId: 'g7' }],
    })
  })

  it('maps Auth.js users with an optional bcrypt column', () => {
    // Act
    const mapped = fromAuthJs({
      users: [{ id: 'a1', email: 'lin@example.com', emailVerified: '2025-05-01', hash: BCRYPT }],
      accounts: [{ userId: 'a1', provider: 'github', providerAccountId: '42', access_token: 't' }],
      passwordField: 'hash',
    })

    // Assert
    expect(mapped[0]).toMatchObject({
      name: 'lin',
      emailVerified: true,
      passwordHash: BCRYPT,
      accounts: [{ providerId: 'github', accountId: '42' }],
    })
  })

  it('maps the name each system uses to a provider Authward has', () => {
    // Arrange
    const names: Record<string, string[]> = {
      google: ['google', 'google.com', 'google-oauth2', 'oauth_google', 'google-one-tap'],
      github: ['github', 'github.com', 'oauth_github'],
      gitlab: ['gitlab', 'oauth_gitlab'],
      microsoft: [
        'microsoft',
        'microsoft.com',
        'windowslive',
        'azure',
        'azure-ad',
        'azure-ad-b2c',
        'microsoft-entra-id',
        'waad',
        'oauth_microsoft',
      ],
      apple: ['apple', 'apple.com', 'oauth_apple'],
      facebook: ['facebook', 'facebook.com', 'oauth_facebook'],
      x: ['x', 'twitter', 'twitter.com', 'oauth_twitter', 'oauth_x'],
      linkedin: ['linkedin', 'linkedin_oidc', 'oauth_linkedin_oidc', 'oauth_linkedin'],
      slack: ['slack', 'slack_oidc', 'oauth_slack'],
      discord: ['discord', 'oauth_discord'],
    }

    // Act
    const wrong = Object.entries(names).flatMap(([id, aliases]) =>
      aliases.filter((alias) => mapProvider(alias) !== id),
    )

    // Assert
    expect(wrong).toEqual([])
    expect(Object.keys(social)).toEqual(expect.arrayContaining(Object.keys(names)))
    expect(['password', 'email', 'auth0', 'phone'].map(mapProvider)).toEqual([
      null,
      null,
      null,
      null,
    ])
    expect(mapProvider('acme-sso')).toBe('acme-sso')
  })

  it('reads Supabase bans, phones and authenticator secrets, unless they are encrypted', () => {
    // Act
    const [ada, bob] = fromSupabase({
      users: [
        {
          id: 'a',
          phone: '15551234567',
          phone_confirmed_at: '2025-01-01',
          banned_until: 'infinity',
          raw_app_meta_data: { role: 'staff' },
        },
        { id: 'b', email: 'b@example.com', banned_until: null },
      ],
      mfaFactors: [
        { user_id: 'a', factor_type: 'totp', status: 'verified', secret: 'JBSWY3DPEHPK3PXP' },
        { user_id: 'b', factor_type: 'totp', status: 'verified', secret: '{"key_id":"k"}' },
      ],
    })

    // Assert
    expect(ada).toMatchObject({
      phoneNumber: '+15551234567',
      phoneNumberVerified: true,
      role: 'staff',
      ban: {},
      twoFactor: { totpSecret: 'JBSWY3DPEHPK3PXP' },
    })
    expect(bob?.ban).toBeUndefined()
    expect(bob?.twoFactor).toEqual({ totpSecret: undefined })
  })

  it('joins Clerk’s CSV with its API users, so linked accounts and bans come along', () => {
    // Act
    const users = fromClerk({
      csv: [{ id: 'u1', primary_email_address: 'g@example.com', password_digest: 'd' }],
      users: [
        {
          id: 'u1',
          banned: true,
          two_factor_enabled: true,
          primary_email_address_id: 'e2',
          email_addresses: [
            { id: 'e1', email_address: 'old@example.com', verification: { status: 'verified' } },
            { id: 'e2', email_address: 'g@example.com', verification: { status: 'verified' } },
          ],
          external_accounts: [{ provider: 'oauth_google', provider_user_id: '77' }],
          created_at: 1_700_000_000_000,
        },
      ],
    })

    // Assert
    expect(users).toHaveLength(1)
    expect(users[0]).toMatchObject({
      email: 'g@example.com',
      emailVerified: true,
      passwordHash: 'd',
      ban: {},
      twoFactor: {},
      accounts: [{ providerId: 'google', accountId: '77' }],
    })
  })
})
