import type { UiClient } from './client'
import { defaultFeatures, type UiFeatures } from './features'
import { safeLinkHref } from './link'
import type { PasskeyActions } from './passkey'
import { gateFor, type StepUpGate } from './step-up'
import { pickUiLocale, translate, type UiLocale, uiLocales } from './strings'
import {
  type Appearance,
  elementClass,
  type SafeLogo,
  safeLogoImage,
  type UiElement,
} from './theme'

/** A sign-in provider, such as `{ id: 'github', label: 'GitHub' }`. */
export interface ProviderOption {
  readonly id: string
  readonly label: string
  /** A small picture for the button: an `https` address or a path on your site. */
  readonly icon?: string | undefined
}

/** Where the screens link to each other. Leave one out to hide that link. */
export interface AuthLinks {
  readonly signIn?: string | undefined
  readonly signUp?: string | undefined
  readonly forgotPassword?: string | undefined
  /** The page that sends the verification email again. */
  readonly verifyEmail?: string | undefined
  /** A sign-in page that shows its form to signed-in people too, for "sign in again". */
  readonly reauthenticate?: string | undefined
}

/** The settings of every kit's `AuthUIProvider` that shape what the screens do. */
export interface AuthUISettings {
  readonly client: UiClient
  /** A locale code such as `ar` or `en-GB`, or a full locale from `defineUiLocale`. */
  readonly locale?: string | UiLocale | undefined
  readonly locales?: readonly UiLocale[] | undefined
  readonly links?: AuthLinks | undefined
  /** Where to go after a sign-in that leaves the page, and where emailed links come back. */
  readonly callbackURL?: string | undefined
  /** Where a provider or an emailed link sends people when it fails. Default: `callbackURL`. */
  readonly errorCallbackURL?: string | undefined
  /** The shortest password. Default: the server's, from `features`, or else 15. */
  readonly minPasswordLength?: number | undefined
  /**
   * What the server has turned on, from `fetchFeatures(client)`. Give only what differs from
   * `defaultFeatures` when you list it yourself, such as `{ magicLink: true }`.
   */
  readonly features?: Partial<UiFeatures> | undefined
  /** The browser side of passkeys, from `@authward/passkey/client`. */
  readonly passkey?: PasskeyActions | undefined
  /** Opens another address, such as a provider's page. Default: `location.assign`. */
  readonly navigate?: ((url: string) => void) | undefined
  /** Extra class names per element, and your logo. */
  readonly appearance?: Appearance | undefined
}

/** What every screen reads from its provider. */
export interface AuthUIValue {
  /** The client to call. It waits for the person when the server wants a confirmation. */
  readonly client: UiClient
  readonly locale: UiLocale
  readonly t: (key: string, values?: Readonly<Record<string, string | number>>) => string
  readonly links: AuthLinks
  /** Where to go after a sign-in. Pass it through `safeRedirect` if it came from a URL. */
  readonly callbackURL: string | undefined
  readonly errorCallbackURL: string | undefined
  readonly minPasswordLength: number
  readonly features: UiFeatures
  readonly passkey: PasskeyActions
  readonly navigate: (url: string) => void
  /** The class names of an element: its own `ag-*` name and yours. */
  readonly cx: (element: UiElement) => string
  readonly logo: SafeLogo | null
  /** Holds calls that need a confirmation. The provider shows the prompt for it. */
  readonly stepUp: StepUpGate
}

function assign(url: string): void {
  globalThis.location?.assign(url)
}

/** Works out what the screens read from the provider's settings. Every kit uses this one. */
export function authUIValue(settings: AuthUISettings): AuthUIValue {
  const { locale: wanted, appearance } = settings
  const locale =
    typeof wanted === 'object' ? wanted : pickUiLocale(wanted, settings.locales ?? uiLocales)
  const features: UiFeatures = { ...defaultFeatures, ...settings.features }
  const stepUp = gateFor(settings.client)
  return {
    client: stepUp.client,
    locale,
    t: (key, values) => translate(locale, key, values),
    links: settings.links ?? {},
    callbackURL: settings.callbackURL,
    errorCallbackURL: settings.errorCallbackURL,
    minPasswordLength: settings.minPasswordLength ?? features.minPasswordLength,
    features,
    passkey: settings.passkey ?? {},
    navigate: settings.navigate ?? assign,
    cx: (element) => elementClass(element, appearance),
    logo: safeLogoImage(appearance?.logo),
    stepUp,
  }
}

/** A provider's button picture, when its address is safe to load. */
export function providerIcon(provider: ProviderOption): string | null {
  const src = safeLinkHref(provider.icon)
  return src && /^(\/|https:)/i.test(src) ? src : null
}

/**
 * A key for "these settings changed". Views build a flow again when it does, and keep the one
 * they have, with everything typed so far, when an equal value only looks new.
 */
export function settingsKey(...values: readonly unknown[]): string {
  return JSON.stringify(values.map((value) => value ?? null))
}
