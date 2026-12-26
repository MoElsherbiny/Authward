import type {
  AppSignIn,
  PasskeyActions,
  PasskeyUse,
  ProviderOption,
  UiFeatures,
} from '@authward/ui-core'

type Answer = ReturnType<AppSignIn>

/**
 * The sign-ins only the device can run: the system browser, links that open the app and the
 * passkey prompt. `authClient.expo` from `@authward/expo` has all of them, so pass it as is.
 * Leave a part out to hide what needs it.
 */
export interface NativeActions {
  readonly signInSocial?: AppSignIn | undefined
  readonly signInSso?: AppSignIn | undefined
  readonly linkSocial?: AppSignIn | undefined
  readonly signInMagicLink?: ((input: { readonly email: string }) => Answer) | undefined
  readonly signInWithPasskey?:
    | ((options?: { readonly use?: PasskeyUse | undefined }) => Answer)
    | undefined
  readonly addPasskey?: ((name?: string) => Answer) | undefined
}

/** The passkey prompts in the shape the flows take them. */
export function nativePasskeys(native: NativeActions): PasskeyActions {
  const { signInWithPasskey, addPasskey } = native
  return {
    signIn: signInWithPasskey && (({ use }) => signInWithPasskey({ use })),
    register: addPasskey && (({ name }) => addPasskey(name)),
  }
}

/** What the server has on, without the ways to sign in that this app can't finish. */
export function nativeFeatures(features: UiFeatures, native: NativeActions): UiFeatures {
  return {
    ...features,
    providers: native.signInSocial ? features.providers : [],
    sso: native.signInSso ? features.sso : [],
    magicLink: features.magicLink && native.signInMagicLink !== undefined,
  }
}

/** The providers people can connect from this app. */
export function linkableProviders(
  features: UiFeatures,
  native: NativeActions,
): readonly ProviderOption[] {
  return native.linkSocial ? features.providers : []
}
