import {
  type AuthUISettings,
  authUIValue,
  safeLinkHref,
  settingsKey,
  type ThemeInput,
} from '@authward/ui-core'
import { type ReactNode, useMemo } from 'react'
import { Linking, useColorScheme, View } from 'react-native'
import { AuthUIContext, type AuthUIValue } from './context'
import { linkableProviders, type NativeActions, nativeFeatures, nativePasskeys } from './native'
import { StepUpPrompt } from './screens/step-up'
import type { StyleOverrides } from './style-names'
import { DARK, LIGHT, resolveTokens } from './tokens'

/** Settings for {@link AuthUIProvider}. */
export interface AuthUIProviderProps
  extends Omit<AuthUISettings, 'navigate' | 'appearance' | 'passkey'> {
  /** `light`, `dark` or `system` (follows the device). Default `system`. */
  readonly colorScheme?: 'light' | 'dark' | 'system' | undefined
  /** Colors, radius and font, with values of their own under `light` and `dark` if you like. */
  readonly theme?: ThemeInput | undefined
  /** Your own styles per element, such as `{ card: { padding: 24 } }`. */
  readonly styles?: StyleOverrides | undefined
  /** Your logo, above the title of every card. Only `https` addresses are kept. */
  readonly logo?: { readonly src: string; readonly alt: string } | undefined
  /**
   * The sign-ins only the device can run, such as `authClient.expo` from `@authward/expo`.
   * Without it, providers, single sign-on, magic links and passkeys stay hidden.
   */
  readonly native?: NativeActions | undefined
  /**
   * Moves to another screen, such as with your router. Without it, only `https` links open,
   * in the browser, and in-app paths stay hidden.
   */
  readonly onNavigate?: ((href: string) => void) | undefined
  /**
   * Copies a secret, such as a new API key or backup codes, with the clipboard module your
   * app already uses (for example `Clipboard.setStringAsync` from `expo-clipboard`).
   * Without it, copy buttons stay hidden and people write the secret down.
   */
  readonly copyText?: ((text: string) => Promise<void> | void) | undefined
  readonly children?: ReactNode
}

const NONE: NativeActions = {}

function openOutside(href: string): void {
  if (href.startsWith('https://')) void Linking.openURL(href)
}

function providerValue(props: AuthUIProviderProps, dark: boolean): AuthUIValue {
  const { native = NONE, onNavigate, logo } = props
  const { cx: _webOnly, ...base } = authUIValue({
    ...props,
    passkey: nativePasskeys(native),
    navigate: onNavigate ?? openOutside,
    appearance: { logo: logo?.src.startsWith('https://') ? logo : undefined },
  })
  return {
    ...base,
    features: nativeFeatures(base.features, native),
    native,
    linkable: linkableProviders(base.features, native),
    tokens: resolveTokens(dark ? DARK : LIGHT, props.theme, dark ? 'dark' : 'light'),
    styles: props.styles,
    linkTarget: (href) => {
      const safe = safeLinkHref(href)
      return safe && (onNavigate || safe.startsWith('https://')) ? safe : undefined
    },
    copyText: props.copyText,
  }
}

/** Gives every screen inside it the client, the wording, the colors and the direction. */
export function AuthUIProvider(props: AuthUIProviderProps): ReactNode {
  const device = useColorScheme()
  const scheme = props.colorScheme ?? 'system'
  const dark = scheme === 'dark' || (scheme === 'system' && device === 'dark')
  const { client, locale, locales, native, onNavigate, copyText } = props
  // Plain settings are compared by value, so inline objects don't redraw every screen.
  const plain = settingsKey(
    [props.links, props.callbackURL, props.errorCallbackURL, props.minPasswordLength],
    [props.features, props.theme, props.styles, props.logo],
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies: `plain` stands for the rest
  const value = useMemo(
    () => providerValue(props, dark),
    [client, locale, locales, native, onNavigate, copyText, dark, plain],
  )
  return (
    <AuthUIContext.Provider value={value}>
      <View style={{ direction: value.locale.dir, flexGrow: 1, flexShrink: 1 }}>
        {props.children}
        <StepUpPrompt />
      </View>
    </AuthUIContext.Provider>
  )
}
