import type { AuthUISettings, AuthUIValue, ThemeInput } from '@authward/ui-core'
import { getContext, setContext } from 'svelte'

/** Settings for `AuthUIProvider`. */
export interface AuthUIProviderProps extends AuthUISettings {
  /** `light`, `dark` or `system` (follows the device). Default `system`. */
  readonly colorScheme?: 'light' | 'dark' | 'system' | undefined
  /** Colors, radius and font, with values of their own under `light` and `dark` if you like. */
  readonly theme?: ThemeInput | undefined
  /** Leave the built-in stylesheet out, to style the `ag-*` classes yourself. */
  readonly unstyled?: boolean | undefined
  /** A CSP nonce for the built-in `<style>` tag. */
  readonly nonce?: string | undefined
}

const KEY: unique symbol = Symbol('authward-ui')

/** Shares the provider's value with every screen inside it. Called by `AuthUIProvider`. */
export function provideAuthUI(read: () => AuthUIValue): void {
  setContext(KEY, read)
}

/**
 * Reads the provider. Call it while a component starts; the function it returns always gives
 * the current value. Throws a clear error when a screen is used outside the provider.
 */
export function useAuthUI(): () => AuthUIValue {
  const read = getContext<(() => AuthUIValue) | undefined>(KEY)
  if (!read) throw new Error('Authward screens must be inside <AuthUIProvider>.')
  return read
}
