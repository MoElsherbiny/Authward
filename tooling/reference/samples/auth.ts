// The `auth` a sample means when it doesn't create one: a real instance with every first-party
// plugin, so a wrong endpoint name, argument or result in a sample is a type error.
import { createAuth } from '@authward/core'
import { devtools } from '@authward/devtools'
import { expo } from '@authward/expo/server'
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
  haveIBeenPwned,
  lastLoginMethod,
  magicLink,
  multiSession,
  oneTimeToken,
  openApi,
  organization,
  phoneNumber,
  privacy,
  riskChecks,
  scim,
  sso,
  ssoSetup,
  trustedDevices,
  twoFactor,
  username,
  webhooks,
} from '@authward/plugins'
import { saml } from '@authward/saml'
import { stripe } from '@authward/stripe'

const send = async (): Promise<void> => {}

export const auth = createAuth({
  database: memoryAdapter(),
  emailAndPassword: { enabled: true },
  plugins: [
    admin(),
    anonymous(),
    apiKey(),
    auditLog(),
    deviceAuthorization({ clients: { cli: { name: 'CLI' } }, verificationURI: '/device' }),
    devtools(),
    emailOtp({ sendVerificationOTP: send }),
    expo(),
    haveIBeenPwned(),
    jwt({
      oidcProvider: { loginPage: '/sign-in', consentPage: '/consent' },
      clientCredentials: {},
    }),
    lastLoginMethod(),
    magicLink({ sendMagicLink: send }),
    multiSession(),
    oneTimeToken(),
    openApi(),
    organization(),
    passkey(),
    phoneNumber({ sms: send }),
    privacy(),
    riskChecks(),
    saml(),
    scim(),
    sso(),
    ssoSetup(),
    stripe({ apiKey: 'sk_test', webhookSecret: 'whsec', plans: [] }),
    trustedDevices(),
    twoFactor(),
    username(),
    webhooks(),
  ],
})
