import { type Auth, type AuthOptions, createAuth } from '@authward/core'
import { createInbox, type Inbox } from './inbox'
import { plainTextHasher } from './plain-text-hasher'
import { type TestHelpers, testHelpers } from './test-helpers'

/** Options for {@link createTestAuth}: those of `createAuth`, and an inbox to share. */
export type TestAuthOptions = AuthOptions & {
  /** The inbox emails go to. Make it first when plugins need it too. Default: a new one. */
  readonly inbox?: Inbox
}

/** An auth instance for tests, with its helpers. */
export interface TestAuth<O extends AuthOptions = AuthOptions> extends TestHelpers {
  readonly auth: Auth<O>
  /** Every email Authward's core would have sent. */
  readonly inbox: Inbox
}

/** Settings a test wants and an app should not have. Yours win over each of them. */
function testDefaults(options: AuthOptions, inbox: Inbox): AuthOptions {
  return {
    secret: crypto.randomUUID() + crypto.randomUUID(),
    baseURL: 'http://localhost:3000',
    // Parallel tests share one address, so limits would refuse some of them.
    rateLimit: { enabled: false },
    ...options,
    emailAndPassword: {
      enabled: true,
      password: plainTextHasher,
      sendResetPassword: inbox.capture('reset-password'),
      sendSecurityNotice: inbox.capture('security-notice'),
      ...options.emailAndPassword,
    },
    emailVerification: {
      sendVerificationEmail: inbox.capture('verify-email'),
      ...options.emailVerification,
    },
    user: {
      ...options.user,
      ...(options.user?.deleteUser
        ? {
            deleteUser: {
              sendDeleteAccountVerification: inbox.capture('delete-account'),
              ...options.user.deleteUser,
            },
          }
        : {}),
      ...(options.user?.changeEmail
        ? {
            changeEmail: {
              sendChangeEmailConfirmation: inbox.capture('change-email'),
              ...options.user.changeEmail,
            },
          }
        : {}),
    },
  }
}

/**
 * Creates an auth instance for tests: a random secret, a fast password hasher, no rate limits,
 * and an inbox instead of an email service. Pass the options your app uses, with a test
 * database, so the tests see your plugins and fields.
 * @example
 * const { auth, signInAs, inbox } = createTestAuth({
 *   database: memoryAdapter(),
 *   plugins: [admin()],
 * })
 * const { headers } = await signInAs({ role: 'admin' })
 */
export function createTestAuth<const O extends TestAuthOptions>(options: O): TestAuth<O> {
  const { inbox = createInbox(), ...rest } = options
  // The defaults add no endpoint, so the types of the options passed in stay right.
  const auth = createAuth(testDefaults(rest as AuthOptions, inbox)) as unknown as Auth<O>
  return { auth, inbox, ...testHelpers(auth) }
}
