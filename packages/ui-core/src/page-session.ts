import type { UiFeatures } from './features'
import type { OneTapSettings } from './one-tap'
import type { AuthPageRoute } from './pages'
import type { AuthUISettings, ProviderOption } from './settings'

/** What the hosted pages need to know about the signed-in session. */
export interface AuthPageSession {
  readonly user: {
    readonly id: string
    readonly name: string | null
    readonly email: string | null
    readonly image: string | null
    /** `null` without the two-factor plugin. */
    readonly twoFactorEnabled: boolean | null
  }
  readonly session: {
    readonly id: string
    /** The open organization, or `null` for the personal account. */
    readonly activeOrganizationId: string | null
  }
}

const textOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null)

/**
 * Picks what the hosted pages need out of a session, from `getSession` on the server or the
 * client. Nothing else about the user reaches the page.
 */
export function toAuthPageSession(data: {
  readonly user: { readonly id: string }
  readonly session: { readonly id: string }
}): AuthPageSession {
  const user = data.user as Readonly<Record<string, unknown>>
  const session = data.session as Readonly<Record<string, unknown>>
  return {
    user: {
      id: data.user.id,
      name: textOrNull(user.name),
      email: textOrNull(user.email),
      image: textOrNull(user.image),
      twoFactorEnabled: typeof user.twoFactorEnabled === 'boolean' ? user.twoFactorEnabled : null,
    },
    session: {
      id: data.session.id,
      activeOrganizationId: textOrNull(session.activeOrganizationId),
    },
  }
}

/** The provider settings a hosted page works out from its address. */
export function authPageSettings(
  route: AuthPageRoute,
): Pick<AuthUISettings, 'links' | 'callbackURL' | 'errorCallbackURL'> {
  const { resetPassword: _own, ...links } = route.links
  return { links, callbackURL: route.returnURL, errorCallbackURL: route.returnURL }
}

/**
 * The One Tap settings of a hosted sign-in page. Someone who was asked to sign in again picks
 * their account by hand, so `autoSelect` is off there.
 */
export function authPageOneTap(
  route: AuthPageRoute,
  oneTap: OneTapSettings | undefined,
): OneTapSettings | undefined {
  return oneTap && route.signInAgain ? { ...oneTap, autoSelect: false } : oneTap
}

/**
 * Which settings the account page shows. Each one follows what the server has turned on, from
 * `features`. Set one here to show or hide it yourself.
 */
export interface AccountPageSettings {
  /** Show "change email". Default: when the server allows it. */
  readonly changeEmail?: boolean | undefined
  /** Show two-step verification. Default: when the `twoFactor` plugin is on. */
  readonly twoFactor?: boolean | undefined
  /** Show passkeys. Default: when the `passkey` plugin is on. */
  readonly passkeys?: boolean | undefined
  /** Providers people can connect, or `false` to hide the connected accounts. */
  readonly providers?: readonly ProviderOption[] | false | undefined
  /** Show API keys. Default: when the `apiKey` plugin is on. */
  readonly apiKeys?: boolean | undefined
  /** Show "delete account". Default: when the server allows it. */
  readonly deleteAccount?: boolean | undefined
}

/** What the account page shows, worked out. */
export interface AccountSections {
  readonly changeEmail: boolean
  /** Change the password, set a first one, or neither when passwords are off. */
  readonly password: 'change' | 'set' | null
  readonly twoFactor: boolean
  readonly passkeys: boolean
  readonly providers: readonly ProviderOption[] | null
  readonly apiKeys: boolean
  readonly deleteAccount: boolean
  /** Whether risky changes can ask for the password: not for users who have none. */
  readonly askPassword: boolean
}

/** Works out the account page from what the server has on and what you asked for. */
export function accountSections(
  features: UiFeatures,
  settings: AccountPageSettings = {},
): AccountSections {
  const { providers = features.providers.length > 0 ? features.providers : false } = settings
  const hasPassword = features.hasPassword ?? features.password
  const change = hasPassword ? 'change' : 'set'
  return {
    changeEmail: settings.changeEmail ?? features.changeEmail,
    password: features.password ? change : null,
    twoFactor: settings.twoFactor ?? features.twoFactor,
    passkeys: settings.passkeys ?? features.passkey,
    providers: providers === false ? null : providers,
    apiKeys: settings.apiKeys ?? features.apiKeys,
    deleteAccount: settings.deleteAccount ?? features.deleteAccount,
    askPassword: hasPassword,
  }
}

/**
 * Opens an address from a hosted page. Your router gets the paths of your own app; provider
 * pages, app links and API routes need a real page load.
 */
export function openPage(url: string, navigate: ((url: string) => void) | undefined): void {
  const inApp = url.startsWith('/') && !url.startsWith('/api/')
  if (inApp && navigate) navigate(url)
  else globalThis.location?.assign(url)
}
