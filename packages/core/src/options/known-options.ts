import type { Logger } from '../logger/logger'
import type { RateLimitOptions } from '../rate-limit/types'
import type {
  EmailAndPasswordOptions,
  EmailVerificationOptions,
  UserOptions,
} from './email-password-types'
import type { SessionOptions } from './session-types'
import type { AdvancedOptions, AuthOptions } from './types'

/** Every key of `T`, so the compiler points here when an option is added or renamed. */
type Names<T> = Readonly<Record<keyof T, true>>

const TOP: Names<AuthOptions> = {
  appName: true,
  secret: true,
  previousSecrets: true,
  baseURL: true,
  basePath: true,
  trustedOrigins: true,
  database: true,
  models: true,
  session: true,
  emailAndPassword: true,
  emailVerification: true,
  emailLinks: true,
  user: true,
  secondaryStorage: true,
  plugins: true,
  rateLimit: true,
  onEvent: true,
  hooks: true,
  databaseHooks: true,
  logger: true,
  telemetry: true,
  advanced: true,
  socialProviders: true,
  accountLinking: true,
  oauthProxy: true,
}

const SESSION: Names<SessionOptions> = {
  additionalFields: true,
  initialFields: true,
  extend: true,
  expiresIn: true,
  updateAge: true,
  freshAge: true,
  disableSessionRefresh: true,
  maxLifetime: true,
  cookieCache: true,
  storeSessionInDatabase: true,
  bearer: true,
}

const EMAIL_AND_PASSWORD: Names<EmailAndPasswordOptions> = {
  enabled: true,
  disableSignUp: true,
  requireEmailVerification: true,
  minPasswordLength: true,
  maxPasswordLength: true,
  autoSignIn: true,
  password: true,
  sendResetPassword: true,
  resetPasswordTokenExpiresIn: true,
  revokeSessionsOnPasswordReset: true,
  passwordHistory: true,
  checkLeakedPasswords: true,
  minPasswordScore: true,
  blockCommonPasswords: true,
  contextWords: true,
  sendSecurityNotice: true,
  lockout: true,
}

const EMAIL_VERIFICATION: Names<EmailVerificationOptions> = {
  sendVerificationEmail: true,
  sendOnSignUp: true,
  sendOnSignIn: true,
  autoSignInAfterVerification: true,
  expiresIn: true,
}

const USER: Names<UserOptions> = {
  additionalFields: true,
  changeEmail: true,
  deleteUser: true,
}

const RATE_LIMIT: Names<RateLimitOptions> = {
  enabled: true,
  window: true,
  max: true,
  storage: true,
  store: true,
  customRules: true,
  withoutIp: true,
}

const ADVANCED: Names<AdvancedOptions> = {
  generateId: true,
  maxBodySize: true,
  fetch: true,
  waitUntil: true,
  cookiePrefix: true,
  useSecureCookies: true,
  crossSubDomainCookies: true,
  cookies: true,
  ipAddressHeaders: true,
  trustedProxies: true,
  disableCSRFCheck: true,
  requestIdHeader: true,
}

const GROUPS: Readonly<Partial<Record<keyof AuthOptions, object>>> = {
  session: SESSION,
  emailAndPassword: EMAIL_AND_PASSWORD,
  emailVerification: EMAIL_VERIFICATION,
  user: USER,
  rateLimit: RATE_LIMIT,
  advanced: ADVANCED,
}

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null

/**
 * Logs each option `createAuth` doesn't know, such as `rateLimit.enabld`. TypeScript can't catch
 * them, because the options' own type is kept for the fields and endpoints they add, and a
 * misspelled security setting would otherwise do nothing without a word.
 */
export function warnAboutUnknownOptions(options: AuthOptions, logger: Logger): void {
  const unknown = Object.keys(options).filter((name) => !Object.hasOwn(TOP, name))
  for (const [group, names] of Object.entries(GROUPS)) {
    const value = options[group as keyof AuthOptions]
    if (!isObject(value)) continue
    for (const name of Object.keys(value))
      if (!Object.hasOwn(names, name)) unknown.push(`${group}.${name}`)
  }
  if (unknown.length > 0)
    logger.warn(`Unknown options do nothing. Check the spelling of: ${unknown.join(', ')}.`)
}
