import {
  type AuthUISettings,
  authUIValue,
  authwardStyles,
  droppedThemeValues,
  type ThemeInput,
  themeStyle,
} from '@authward/ui-core'
import h from '@solidjs/h'
import { createMemo, type Element as SolidElement } from 'solid-js'
import { AuthUIContext } from './context'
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
  readonly children?: SolidElement | undefined
}

/**
 * Gives every screen inside it the client, the wording, the theme and the direction.
 * `@solidjs/h` makes DOM nodes, so on a server this renders nothing: load the screens in the
 * browser, such as with SolidStart's `clientOnly`.
 */
export function AuthUIProvider(props: AuthUIProviderProps): SolidElement {
  if (typeof document === 'undefined') return null as unknown as SolidElement
  const value = createMemo(() => authUIValue(props))
  return h(AuthUIContext, { value: () => value }, () => [
    props.unstyled ? null : h('style', { nonce: props.nonce }, authwardStyles),
    h(
      'div',
      {
        class: 'ag-root',
        dir: () => value().locale.dir,
        lang: () => value().locale.code,
        'data-theme': () => props.colorScheme ?? 'system',
        'data-theme-dropped': () => droppedThemeValues(props.theme).join(' ') || undefined,
        style: () => themeStyle(props.theme),
      },
      () => props.children,
      h(StepUpPrompt, {}),
    ),
  ]) as unknown as SolidElement
}
