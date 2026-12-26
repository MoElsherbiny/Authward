import type { UiClient } from './client'
import type { ProviderOption } from './settings'
import type { UiMessageKey } from './strings'

/**
 * What the server has turned on. Sign-in and account screens show only what is on here. Get
 * it with {@link fetchFeatures}, or on the server with `featuresFrom(await auth.api.uiConfig())`.
 */
export interface UiFeatures {
  readonly password: boolean
  readonly signUp: boolean
  /** Sign in with a username as well as an email. */
  readonly username: boolean
  /** The social providers to offer, in order. */
  readonly providers: readonly ProviderOption[]
  readonly magicLink: boolean
  readonly emailCode: boolean
  readonly phoneCode: boolean
  readonly passkey: boolean
  /** Single sign-on by work email, through OpenID Connect or SAML connections. */
  readonly sso: readonly ('sso' | 'saml')[]
  readonly twoFactor: boolean
  /** Days a trusted device skips the second step, or 0 when devices can't be trusted. */
  readonly trustDeviceDays: number
  readonly changeEmail: boolean
  readonly deleteAccount: boolean
  readonly apiKeys: boolean
  readonly minPasswordLength: number
  /** Whether the signed-in user has a password. `null` when it isn't known. */
  readonly hasPassword: boolean | null
}

/** What the screens assume when nobody told them: password sign-in and nothing else. */
export const defaultFeatures: UiFeatures = {
  password: true,
  signUp: true,
  username: false,
  providers: [],
  magicLink: false,
  emailCode: false,
  phoneCode: false,
  passkey: false,
  sso: [],
  twoFactor: false,
  trustDeviceDays: 30,
  changeEmail: false,
  deleteAccount: false,
  apiKeys: false,
  minPasswordLength: 15,
  hasPassword: null,
}

type Loose = Readonly<Record<string, unknown>>
const objectOf = (value: unknown): Loose =>
  typeof value === 'object' && value !== null ? (value as Loose) : {}

function providersOf(value: unknown): ProviderOption[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    const { id, label } = objectOf(item)
    return typeof id === 'string' && typeof label === 'string' ? [{ id, label }] : []
  })
}

const numberOr = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

/** Reads the answer of `GET /ui-config`. Anything missing or misshapen counts as off. */
export function featuresFrom(config: unknown): UiFeatures {
  const root = objectOf(config)
  const email = objectOf(root.emailPassword)
  const plugins = objectOf(root.plugins)
  const has = (id: string): boolean => id in plugins
  return {
    password: email.enabled === true,
    signUp: email.signUp === true,
    username: has('username'),
    providers: providersOf(root.providers),
    magicLink: has('magic-link'),
    emailCode: has('email-otp'),
    phoneCode: has('phone-number'),
    passkey: has('passkey'),
    sso: (['sso', 'saml'] as const).filter(has),
    twoFactor: has('two-factor'),
    trustDeviceDays: has('trusted-devices')
      ? numberOr(objectOf(plugins['trusted-devices']).days, 30)
      : 0,
    changeEmail: root.changeEmail === true,
    deleteAccount: root.deleteAccount === true,
    apiKeys: has('api-key'),
    minPasswordLength: numberOr(email.minPasswordLength, defaultFeatures.minPasswordLength),
    hasPassword: typeof root.hasPassword === 'boolean' ? root.hasPassword : null,
  }
}

/** Asks the server what is turned on. Resolves `null` when it can't be reached. */
export async function fetchFeatures(client: UiClient): Promise<UiFeatures | null> {
  const result = await client.$fetch<unknown>({ path: '/ui-config', method: 'GET' })
  return result.error ? null : featuresFrom(result.data)
}

/** Whether someone can confirm it's them with a password: unless they are known to have none. */
export function canConfirmPassword(features: UiFeatures): boolean {
  return features.password && features.hasPassword !== false
}

/** A way to sign in that has a small form of its own, besides the password. */
export type SignInMethod = 'magic-link' | 'email-code' | 'phone-code' | 'sso'

/** The other ways to sign in that are on, with the wording of their buttons. */
export function signInMethods(
  features: UiFeatures,
): readonly { readonly id: SignInMethod; readonly label: UiMessageKey }[] {
  const all = [
    { id: 'magic-link', label: 'actions.useEmailLink', on: features.magicLink },
    { id: 'email-code', label: 'actions.useEmailCode', on: features.emailCode },
    { id: 'phone-code', label: 'actions.usePhone', on: features.phoneCode },
    { id: 'sso', label: 'actions.useSso', on: features.sso.length > 0 },
  ] as const
  return all.filter((method) => method.on).map(({ id, label }) => ({ id, label }))
}
