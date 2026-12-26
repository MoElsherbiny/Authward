import { Directive, type InputSignal, input } from '@angular/core'
import type {
  Appearance,
  AuthLinks,
  AuthUISettings,
  PasskeyActions,
  ThemeInput,
  UiClient,
  UiFeatures,
  UiLocale,
} from '@authward/ui-core'

/** The settings `<ag-auth-ui-provider>` and `<ag-auth-page>` share, as inputs. */
@Directive()
export abstract class ProviderSettings {
  readonly client: InputSignal<UiClient> = input.required<UiClient>()
  /** A locale code such as `ar` or `en-GB`, or a full locale from `defineUiLocale`. */
  readonly locale: InputSignal<string | UiLocale | undefined> = input<
    string | UiLocale | undefined
  >()
  readonly locales: InputSignal<readonly UiLocale[] | undefined> = input<
    readonly UiLocale[] | undefined
  >()
  /** `light`, `dark` or `system` (follows the device). Default `system`. */
  readonly colorScheme: InputSignal<'light' | 'dark' | 'system' | undefined> = input<
    'light' | 'dark' | 'system' | undefined
  >()
  /** Colors, radius and font, with values of their own under `light` and `dark` if you like. */
  readonly theme: InputSignal<ThemeInput | undefined> = input<ThemeInput | undefined>()
  /** The shortest password. Default: the server's, from `features`, or else 15. */
  readonly minPasswordLength: InputSignal<number | undefined> = input<number | undefined>()
  /** What the server has turned on, from `fetchFeatures(client)`. */
  readonly features: InputSignal<Partial<UiFeatures> | undefined> = input<
    Partial<UiFeatures> | undefined
  >()
  /** The browser side of passkeys, from `@authward/passkey/client`. */
  readonly passkey: InputSignal<PasskeyActions | undefined> = input<PasskeyActions | undefined>()
  /** Opens another address, such as a provider's page. Default: `location.assign`. */
  readonly navigate: InputSignal<((url: string) => void) | undefined> = input<
    ((url: string) => void) | undefined
  >()
  /** Extra class names per element, and your logo. */
  readonly appearance: InputSignal<Appearance | undefined> = input<Appearance | undefined>()
  /** Leave the built-in stylesheet out, to style the `ag-*` classes yourself. */
  readonly unstyled: InputSignal<boolean | undefined> = input<boolean | undefined>()
  /** A CSP nonce for the built-in `<style>` tag. */
  readonly nonce: InputSignal<string | undefined> = input<string | undefined>()

  /** The inputs that shape what the screens do, as `authUIValue` takes them. */
  protected settings(): AuthUISettings {
    return {
      client: this.client(),
      locale: this.locale(),
      locales: this.locales(),
      minPasswordLength: this.minPasswordLength(),
      features: this.features(),
      passkey: this.passkey(),
      navigate: this.navigate(),
      appearance: this.appearance(),
    }
  }
}

/** The settings a hosted page works out from its address, as inputs of the provider. */
@Directive()
export abstract class ProviderAddresses extends ProviderSettings {
  readonly links: InputSignal<AuthLinks | undefined> = input<AuthLinks | undefined>()
  /** Where to go after a sign-in that leaves the page, and where emailed links come back. */
  readonly callbackURL: InputSignal<string | undefined> = input<string | undefined>()
  /** Where a provider or an emailed link sends people when it fails. Default: `callbackURL`. */
  readonly errorCallbackURL: InputSignal<string | undefined> = input<string | undefined>()
}
