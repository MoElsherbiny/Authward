import {
  type AuthUISettings,
  authUIValue,
  authwardStyles,
  droppedThemeValues,
  type ThemeInput,
  themeStyle,
} from '@authward/ui-core'
import { computed, type DefineSetupFnComponent, defineComponent, h, provide } from 'vue'
import { AUTH_UI } from './context'
import { StepUpPrompt } from './forms/step-up'

/** Settings for {@link AuthUIProvider}. */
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

/** The names of the provider's settings, which hosted pages take too. */
export const PROVIDER_PROPS = [
  'client',
  'locale',
  'locales',
  'links',
  'callbackURL',
  'errorCallbackURL',
  'minPasswordLength',
  'features',
  'passkey',
  'navigate',
  'appearance',
  'colorScheme',
  'theme',
  'unstyled',
  'nonce',
] as const

/** Gives every screen inside it the client, the wording, the theme and the direction. */
export const AuthUIProvider: DefineSetupFnComponent<AuthUIProviderProps> = defineComponent(
  (props: AuthUIProviderProps, { slots }) => {
    const value = computed(() => authUIValue(props))
    provide(AUTH_UI, value)
    return () => {
      const { locale } = value.value
      const dropped = droppedThemeValues(props.theme)
      return [
        // As HTML: Vue escapes the quotes in the text of a style tag on the server. It is our
        // own constant stylesheet.
        props.unstyled ? null : h('style', { nonce: props.nonce, innerHTML: authwardStyles }),
        h(
          'div',
          {
            class: 'ag-root',
            dir: locale.dir,
            lang: locale.code,
            'data-theme': props.colorScheme ?? 'system',
            'data-theme-dropped': dropped.length > 0 ? dropped.join(' ') : undefined,
            style: themeStyle(props.theme),
          },
          [slots.default?.(), h(StepUpPrompt)],
        ),
      ]
    }
  },
  { name: 'AuthUIProvider', props: [...PROVIDER_PROPS] },
)
