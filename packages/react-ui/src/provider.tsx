import {
  type AuthUISettings,
  authUIValue,
  authwardStyles,
  droppedThemeValues,
  type ThemeInput,
  themeStyle,
} from '@authward/ui-core'
import { type ReactNode, useMemo } from 'react'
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
  readonly children?: ReactNode
}

/** Gives every screen inside it the client, the wording, the theme and the direction. */
export function AuthUIProvider(props: AuthUIProviderProps): ReactNode {
  const { client, locale, locales, links, callbackURL, errorCallbackURL, minPasswordLength } = props
  const { features, passkey, navigate, appearance } = props
  const value = useMemo(
    () =>
      authUIValue({
        client,
        locale,
        locales,
        links,
        callbackURL,
        errorCallbackURL,
        minPasswordLength,
        features,
        passkey,
        navigate,
        appearance,
      }),
    [
      client,
      locale,
      locales,
      links,
      callbackURL,
      errorCallbackURL,
      minPasswordLength,
      features,
      passkey,
      navigate,
      appearance,
    ],
  )
  const dropped = droppedThemeValues(props.theme)
  return (
    <AuthUIContext.Provider value={value}>
      {props.unstyled ? null : (
        // As HTML: React 18 escapes the quotes in the text of a style tag on the server.
        // biome-ignore lint/security/noDangerouslySetInnerHtml: our own constant stylesheet
        <style nonce={props.nonce} dangerouslySetInnerHTML={{ __html: authwardStyles }} />
      )}
      <div
        className="ag-root"
        dir={value.locale.dir}
        lang={value.locale.code}
        data-theme={props.colorScheme ?? 'system'}
        data-theme-dropped={dropped.length > 0 ? dropped.join(' ') : undefined}
        style={themeStyle(props.theme)}
      >
        {props.children}
        <StepUpPrompt />
      </div>
    </AuthUIContext.Provider>
  )
}
