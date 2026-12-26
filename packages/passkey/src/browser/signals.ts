import {
  type SendSignalAllAcceptedCredentialsOpts,
  type SendSignalCurrentUserDetailsOpts,
  type SendSignalUnknownCredentialOpts,
  sendSignal,
} from '@simplewebauthn/browser'
import { type Loaded, load, type PasskeyAuthClient, type PasskeyResult } from './types'

type Signal =
  | SendSignalAllAcceptedCredentialsOpts
  | SendSignalCurrentUserDetailsOpts
  | SendSignalUnknownCredentialOpts

/** The answer of `/passkey/signal-data`. */
interface SignalData {
  readonly rpId: string
  readonly userId: string
  readonly userName: string
  readonly displayName: string
  readonly passkeys: readonly { readonly id: string; readonly credentialId: string }[]
}

/** Signals are a courtesy to the password manager. Many browsers don't have them yet. */
async function signal(message: Signal): Promise<void> {
  await sendSignal(message).catch(() => undefined)
}

const readSignalData = (client: PasskeyAuthClient): Promise<Loaded<SignalData>> =>
  load<SignalData>(client, { path: '/passkey/signal-data', method: 'GET' })

const accepted = (data: SignalData, except?: string): Signal => ({
  signalName: 'allAcceptedCredentials',
  rpID: data.rpId,
  userID: data.userId,
  allAcceptedCredentialIDs: data.passkeys
    .filter((passkey) => passkey.id !== except)
    .map((passkey) => passkey.credentialId),
})

/** Tells the password manager that this site doesn't know a passkey, so it stops offering it. */
export const signalUnknown = (rpID: string, credentialID: string): Promise<void> =>
  signal({ signalName: 'unknownCredential', rpID, credentialID })

/**
 * Brings the user's password manager up to date: it drops passkeys that were removed and shows
 * the current name and email. Call it after sign-in and after the name or email changes. It
 * does nothing in browsers without the Signal API.
 */
export async function syncPasskeys(client: PasskeyAuthClient): Promise<PasskeyResult<null>> {
  const { data, error } = await readSignalData(client)
  if (error) return { data: null, error }
  await signal(accepted(data))
  await signal({
    signalName: 'currentUserDetails',
    rpID: data.rpId,
    userID: data.userId,
    userName: data.userName,
    userDisplayName: data.displayName,
  })
  return { data: null, error: null }
}

/** Removes a passkey from the account, and from the user's password manager if it can. */
export async function removePasskey(
  client: PasskeyAuthClient,
  passkey: { readonly id: string },
): Promise<PasskeyResult<{ status: boolean }>> {
  // Read first: with the last passkey gone, the account no longer knows its user handle.
  const before = await readSignalData(client)
  const removed = await client.$fetch<{ status: boolean }>({
    path: '/passkey/delete-passkey',
    method: 'POST',
    body: { id: passkey.id },
  })
  if (!removed.error && before.data) await signal(accepted(before.data, passkey.id))
  return removed
}
