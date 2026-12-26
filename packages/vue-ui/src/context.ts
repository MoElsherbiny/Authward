import { type AuthUIValue, settingsKey } from '@authward/ui-core'
import {
  type ComputedRef,
  type DefineSetupFnComponent,
  defineComponent,
  h,
  type InjectionKey,
  inject,
  type RenderFunction,
} from 'vue'

/** Carries the provider's value to the screens. Use {@link useAuthUI} to read it. */
export const AUTH_UI: InjectionKey<ComputedRef<AuthUIValue>> = Symbol('authward-ui')

/** Reads the provider. Throws a clear error when a screen is used outside it. */
export function useAuthUI(): ComputedRef<AuthUIValue> {
  const value = inject(AUTH_UI, null)
  if (!value) throw new Error('Authward screens must be inside <AuthUIProvider>.')
  return value
}

/**
 * Defines a screen that starts over when one of the settings its flow is made from changes
 * by value. An equal value that only looks new keeps the flow and everything typed so far.
 */
export function defineScreen<P extends object>(
  setup: (props: P) => RenderFunction,
  options: {
    readonly name: string
    readonly props?: readonly (keyof P & string)[]
    readonly settings?: (props: P, ui: AuthUIValue) => readonly unknown[]
  },
): DefineSetupFnComponent<P> {
  const { name, settings } = options
  const props = [...(options.props ?? [])]
  const Inner = defineComponent(setup as never, { name, props } as never) as never
  if (!settings) return Inner
  return defineComponent(
    ((own: P) => {
      const ui = useAuthUI()
      return () => h(Inner, { ...own, key: settingsKey(...settings(own, ui.value)) } as never)
    }) as never,
    { name, props } as never,
  ) as never
}
