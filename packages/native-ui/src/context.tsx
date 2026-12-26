import type { AuthUIValue as BaseValue, ProviderOption } from '@authward/ui-core'
import { type Context, createContext, useContext } from 'react'
import type { NativeActions } from './native'
import type { StyleOverrides } from './style-names'
import type { Tokens } from './tokens'

/** What every screen reads from `AuthUIProvider`. */
export interface AuthUIValue extends Omit<BaseValue, 'cx'> {
  readonly tokens: Tokens
  /** Your own styles per element, laid over the built-in ones. */
  readonly styles: StyleOverrides | undefined
  /** The sign-ins the device runs, from the provider's `native`. */
  readonly native: NativeActions
  /** The providers people can connect from this app. */
  readonly linkable: readonly ProviderOption[]
  /**
   * The address a link may open, or `undefined` to hide it: no `javascript:` or
   * protocol-relative links, and in-app paths only when the app gave `onNavigate`.
   */
  readonly linkTarget: (href: string | undefined) => string | undefined
  /** Copies a secret for the copy buttons, or `undefined` to hide them. */
  readonly copyText: ((text: string) => Promise<void> | void) | undefined
}

/** Carries the provider's value to the screens. Use {@link useAuthUI} to read it. */
export const AuthUIContext: Context<AuthUIValue | null> = createContext<AuthUIValue | null>(null)

/** Reads the provider. Throws a clear error when a screen is used outside it. */
export function useAuthUI(): AuthUIValue {
  const value = useContext(AuthUIContext)
  if (!value) throw new Error('Authward screens must be inside <AuthUIProvider>.')
  return value
}
