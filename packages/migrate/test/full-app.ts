import { type AuthOptions, createAuth, createScryptHasher } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
import { admin, organization, phoneNumber, twoFactor, username } from '@authward/plugins'
import { legacyPasswords } from '../src'
import { betterAuthHash } from './fixture'

export const BASE = 'http://app.test'
/** 32 letters and digits, as Better Auth makes them. */
export const TOTP = 'aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY'

/** An app with a user field of its own and the given plugins. */
export function app(plugins: NonNullable<AuthOptions['plugins']> = []) {
  return createAuth({
    secret: 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM',
    database: memoryAdapter(),
    baseURL: BASE,
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      password: legacyPasswords({ current: createScryptHasher({ logN: 10 }) }),
    },
    user: { additionalFields: { plan: { type: 'string', required: false } } },
    plugins,
  })
}

/** An app with every plugin an import can fill. */
export const everything = () =>
  app([admin(), username(), phoneNumber({ sendOTP: () => undefined }), twoFactor(), organization()])

/** A Better Auth database: a full user, a banned one, and one whose ban has ended. */
export const betterAuth = {
  users: [
    {
      id: 'ada',
      name: 'Ada',
      email: 'ada@example.com',
      emailVerified: 1,
      createdAt: 1_700_000_000,
      username: 'ada',
      displayUsername: 'Ada_L',
      phoneNumber: '+15551234567',
      phoneNumberVerified: true,
      role: 'admin',
      twoFactorEnabled: true,
      plan: 'pro',
    },
    {
      id: 'eve',
      name: 'Eve',
      email: 'eve@example.com',
      banned: true,
      banReason: 'spam',
      banExpires: null,
    },
    { id: 'past', name: 'Past', email: 'past@example.com', banned: true, banExpires: '2020-01-01' },
  ],
  accounts: [
    {
      userId: 'ada',
      providerId: 'credential',
      accountId: 'ada',
      password: betterAuthHash('engine'),
    },
  ],
  twoFactor: [{ userId: 'ada', secret: TOTP, backupCodes: '["abcde-fghij"]' }],
  fields: ['plan'],
}
