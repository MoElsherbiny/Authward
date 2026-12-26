import { describe, expect, it } from 'vitest'
import type { ProfileInput } from '../oauth/types'
import { google } from './google'

const profileOf = (hd: string | undefined, claim?: string) =>
  google({ clientId: 'id', clientSecret: 'secret', ...(hd ? { hd } : {}) }).getProfile({
    claims: {
      sub: '1',
      email: 'ada@acme.com',
      email_verified: true,
      ...(claim ? { hd: claim } : {}),
    },
  } as unknown as ProfileInput)

describe('google hd', () => {
  it.each([
    ['acme.com', undefined],
    ['acme.com', 'evil.com'],
    ['*', undefined],
  ])('with %s refuses an account whose domain is %s', async (hd, claim) => {
    // Act & Assert
    await expect(profileOf(hd, claim)).rejects.toMatchObject({ code: 'ACCESS_DENIED' })
  })

  it.each([
    ['acme.com', 'Acme.com'],
    ['*', 'any.com'],
    [undefined, undefined],
  ])('with %s allows an account whose domain is %s', async (hd, claim) => {
    // Act & Assert
    await expect(profileOf(hd, claim)).resolves.toMatchObject({ id: '1' })
  })
})
