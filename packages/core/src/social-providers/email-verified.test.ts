import { describe, expect, it } from 'vitest'
import type { OAuthProvider, ProfileInput } from '../oauth/types'
import * as all from './index'

const secrets = { clientId: 'id', clientSecret: 'secret' }
const email = 'ada@example.com'

function profileOf(
  provider: OAuthProvider,
  answer: unknown,
  extra: { claims?: Record<string, unknown>; raw?: Record<string, unknown>; idToken?: string } = {},
) {
  const input = {
    tokens: { accessToken: 'at', idToken: extra.idToken, raw: extra.raw ?? {} },
    claims: extra.claims,
    getJson: async () => {
      if (answer === undefined) throw new Error('unexpected request')
      return answer
    },
  }
  return provider.getProfile(input as unknown as ProfileInput)
}

describe('emails that never count as verified', () => {
  it.each([
    ['amazon', all.amazon(secrets), { user_id: '1', email, email_verified: true }],
    ['atlassian', all.atlassian(secrets), { account_id: '1', email, email_verified: true }],
    ['figma', all.figma(secrets), { id: '1', email, email_verified: true }],
    ['line', all.line(secrets), { sub: '1', email, email_verified: true }],
    ['linear', all.linear(secrets), { data: { viewer: { id: '1', email } } }],
    ['spotify', all.spotify(secrets), { account_id: '1', id: 'old', email }],
    ['zoom', all.zoom(secrets), { id: '1', email, verified: 1 }],
  ])('%s', async (_name, provider, answer) => {
    // Act
    const profile = await profileOf(provider, answer)

    // Assert
    expect(profile).toMatchObject({ id: '1', email, emailVerified: false })
  })

  it.each([
    ['reddit', all.reddit(secrets), { id: '1', name: 'ada', has_verified_email: true }],
    ['tiktok', all.tiktok(secrets), { data: { user: { open_id: '1', display_name: 'ada' } } }],
  ])('%s has no email at all', async (_name, provider, answer) => {
    // Act
    const profile = await profileOf(provider, answer)

    // Assert
    expect(profile).toMatchObject({ id: '1', name: 'ada', email: undefined, emailVerified: false })
  })
})

describe('emails that count as verified only when the provider says so', () => {
  it.each([
    [true, true, true],
    [true, false, false],
    [false, true, false],
    [undefined, undefined, false],
  ])('Kakao: valid %s and verified %s gives %s', async (valid, verified, expected) => {
    // Arrange
    const account = { email, is_email_valid: valid, is_email_verified: verified }

    // Act
    const profile = await profileOf(all.kakao(secrets), { id: 12, kakao_account: account })

    // Assert
    expect(profile).toMatchObject({ id: '12', email, emailVerified: expected })
  })

  it.each([
    [true, true],
    [false, false],
    [undefined, false],
  ])('Notion: email_verified %s gives %s', async (flag, expected) => {
    // Arrange
    const user = { id: 'n', person: { email, email_verified: flag } }

    // Act
    const profile = await profileOf(all.notion(secrets), undefined, { raw: { owner: { user } } })

    // Assert
    expect(profile).toMatchObject({ id: 'n', email, emailVerified: expected })
  })

  it('PayPal falls back to user_id and reads email_verified', async () => {
    // Act
    const checked = await profileOf(all.paypal(secrets), {
      user_id: 'p',
      email,
      email_verified: true,
    })
    const unchecked = await profileOf(all.paypal(secrets), { sub: 'p', email })

    // Assert
    expect(checked).toMatchObject({ id: 'p', emailVerified: true })
    expect(unchecked).toMatchObject({ id: 'p', emailVerified: false })
  })

  it.each([
    ['asana', all.asana(secrets)],
    ['dropbox', all.dropbox(secrets)],
    ['roblox', all.roblox(secrets)],
    ['twitch', all.twitch(secrets)],
    ['cognito', all.cognito({ ...secrets, domain: 'a.example', userPoolId: 'eu-west-1_Ab1' })],
  ])('%s follows the claim', async (_name, provider) => {
    // Arrange
    const claims = { sub: '1', email }

    // Act
    const yes = await profileOf(provider, undefined, {
      claims: { ...claims, email_verified: true },
    })
    const no = await profileOf(provider, undefined, { claims })

    // Assert
    expect([yes.emailVerified, no.emailVerified]).toEqual([true, false])
  })
})

describe.each([
  ['salesforce', all.salesforce(secrets)],
  ['huggingface', all.huggingface(secrets)],
  ['vercel', all.vercel(secrets)],
])('%s takes the email from userinfo', (_name, provider) => {
  const claims = { sub: '1', email, email_verified: true }

  it('ignores the ID token when userinfo says the email is unverified', async () => {
    // Act
    const answer = { sub: '1', email, email_verified: false }
    const profile = await profileOf(provider, answer, { claims })

    // Assert
    expect(profile).toMatchObject({ id: '1', email, emailVerified: false })
  })

  it.each([
    ['is about someone else', { sub: '2', email: 'eve@example.com', email_verified: true }],
    ['has no email', { sub: '1', email_verified: true }],
    ['can not be reached', undefined],
  ])('keeps the email unverified when userinfo %s', async (_case, answer) => {
    // Act
    const profile = await profileOf(provider, answer, { claims })

    // Assert
    expect(profile).toMatchObject({ id: '1', email, emailVerified: false })
  })
})

describe('Microsoft', () => {
  it('does not let xms_edov verify a user name used as the email', async () => {
    // Act
    const profile = await profileOf(all.microsoft(secrets), undefined, {
      claims: { sub: 's', preferred_username: 'ada@contoso.com', xms_edov: true },
    })

    // Assert
    expect(profile).toMatchObject({ email: 'ada@contoso.com', emailVerified: false })
  })
})
