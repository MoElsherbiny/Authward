import type { AuthUIValue } from '@authward/ui-core'
import { createContext, useContext } from 'react'

/** Carries the provider's value to the screens. Use {@link useAuthUI} to read it. */
export const AuthUIContext: React.Context<AuthUIValue | null> = createContext<AuthUIValue | null>(
  null,
)

/** Reads the provider. Throws a clear error when a screen is used outside it. */
export function useAuthUI(): AuthUIValue {
  const value = useContext(AuthUIContext)
  if (!value) throw new Error('Authward screens must be inside <AuthUIProvider>.')
  return value
}
