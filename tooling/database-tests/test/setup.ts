import { type Adapter, type AuthPlugin, createAuth, toTables } from '@authward/core'
import { jwt } from '@authward/jwt'
import { memoryAdapter } from '@authward/memory'
import { passkey } from '@authward/passkey'
import {
  admin,
  anonymous,
  apiKey,
  auditLog,
  deviceAuthorization,
  emailOtp,
  lastLoginMethod,
  organization,
  phoneNumber,
  privacy,
  riskChecks,
  scim,
  sso,
  ssoSetup,
  trustedDevices,
  twoFactor,
  webhooks,
} from '@authward/plugins'
import { saml } from '@authward/saml'

export const BASE = 'http://localhost:3000'
const noop = async (): Promise<void> => {}

/** Every first-party plugin that adds a table or a column. */
const plugins: () => AuthPlugin[] = () => [
  admin(),
  anonymous(),
  apiKey(),
  auditLog(),
  deviceAuthorization({ clients: { cli: { name: 'CLI' } }, verificationURI: '/device' }),
  emailOtp({ sendVerificationOTP: noop }),
  lastLoginMethod({ storeInDatabase: true }),
  organization(),
  phoneNumber({ sms: noop }),
  privacy(),
  riskChecks(),
  scim(),
  sso(),
  ssoSetup(),
  trustedDevices(),
  twoFactor(),
  webhooks(),
  passkey(),
  jwt({ oidcProvider: { loginPage: '/sign-in', consentPage: '/consent' }, clientCredentials: {} }),
  saml(),
]

/** An auth instance with every plugin, over one database. */
export function authWith(database: Adapter) {
  return createAuth({
    secret: 'kq3Vb8Lr2Xz9Pw4Nt7Hc1Jm6Yd5Fs0GaQ',
    baseURL: BASE,
    database,
    emailAndPassword: { enabled: true },
    session: { bearer: true },
    rateLimit: { enabled: true, storage: 'database' },
    plugins: plugins(),
  })
}

/** Every table of every plugin. */
export const tables = toTables(authWith(memoryAdapter()).schema)
