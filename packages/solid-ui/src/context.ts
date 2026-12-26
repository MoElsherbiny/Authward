import { type AuthUIValue, settingsKey } from '@authward/ui-core'
import {
  type Accessor,
  type Context,
  createContext,
  createMemo,
  type Element as SolidElement,
  untrack,
  useContext,
} from 'solid-js'

/** Carries the provider's value to the screens. Use {@link useAuthUI} to read it. */
export const AuthUIContext: Context<Accessor<AuthUIValue> | null> =
  createContext<Accessor<AuthUIValue> | null>(null)

/** Reads the provider. Throws a clear error when a screen is used outside it. */
export function useAuthUI(): Accessor<AuthUIValue> {
  const value = useContext(AuthUIContext)
  if (!value) throw new Error('Authward screens must be inside <AuthUIProvider>.')
  return value
}

/**
 * Makes a screen start over when one of the settings its flow is made from changes by value.
 * An equal value that only looks new keeps the flow and everything typed so far.
 */
export function keyed<P>(
  screen: (props: P) => SolidElement,
  settings: (props: P, ui: AuthUIValue) => readonly unknown[],
): (props: P) => SolidElement {
  return (props) => {
    const ui = useAuthUI()
    const key = createMemo(() => settingsKey(...settings(props, ui())))
    // A memo, so a screen that switches views by itself is not built again each time it does.
    return createMemo(() => {
      key()
      return untrack(() => screen(props))
    }) as unknown as SolidElement
  }
}

/**
 * Shows one of several views, and builds a view only when `pick` chooses again. Without the
 * memo, Solid would read a view's own state here too, and build it again on every change.
 */
export function switching(pick: () => unknown): SolidElement {
  return createMemo(() => {
    const view = pick()
    return typeof view === 'function' ? untrack(view as () => unknown) : view
  }) as unknown as SolidElement
}
