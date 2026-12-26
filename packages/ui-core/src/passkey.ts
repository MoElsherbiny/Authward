import type { ClientResult } from '@authward/client'

/** Adds a passkey with the browser prompt, such as `addPasskey` from `@authward/passkey/client`. */
export type RegisterPasskey = (options: {
  readonly name?: string
}) => Promise<ClientResult<unknown>>

/** What a passkey is asked for: to sign in, as the second step, or to confirm a change. */
export type PasskeyUse = 'sign-in' | 'two-factor' | 'step-up'

/**
 * Runs the passkey prompt, such as `signInWithPasskey` from `@authward/passkey/client`. With
 * `autoFill` it waits in the email field's autofill instead of opening a prompt.
 */
export type SignInWithPasskey = (options: {
  readonly use?: PasskeyUse
  readonly autoFill?: boolean
}) => Promise<ClientResult<unknown>>

/** The browser side of passkeys. Leave a part out to turn it off. */
export interface PasskeyActions {
  readonly signIn?: SignInWithPasskey | undefined
  readonly register?: RegisterPasskey | undefined
}

interface Conditional {
  readonly PublicKeyCredential?: {
    readonly isConditionalMediationAvailable?: () => Promise<boolean>
  }
}

/** True when this browser can offer passkeys in a field's autofill. */
export async function canAutofillPasskeys(): Promise<boolean> {
  try {
    const { PublicKeyCredential } = globalThis as unknown as Conditional
    return (await PublicKeyCredential?.isConditionalMediationAvailable?.()) === true
  } catch {
    return false
  }
}
