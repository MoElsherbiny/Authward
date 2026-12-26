import {
  type AccountPageSettings,
  type AuthPageSession,
  accountSections,
  type FlowError,
} from '@authward/ui-core'
import type { ReactNode } from 'react'
import { useAuthUI } from '../context'
import { ChangeEmail, ChangePassword, ProfileSettings } from '../forms/account'
import { ApiKeys } from '../forms/api-keys'
import { DeleteAccount } from '../forms/delete-account'
import { Passkeys } from '../forms/passkeys'
import { LinkedAccounts, Sessions } from '../forms/sessions'
import { SetPassword } from '../forms/set-password'
import { TwoFactorSetup } from '../forms/two-factor-setup'
import { Messages } from '../primitives'

/** Settings for the account page, on top of what the server has turned on. */
export interface AccountPageOptions extends AccountPageSettings {
  /** Draws the QR code on the two-step setup screen. */
  readonly renderQr?: ((uri: string) => ReactNode) | undefined
}

/** Every account setting the server has on, in one column. */
export function AccountPage(props: {
  readonly session: AuthPageSession
  readonly account?: AccountPageOptions | undefined
  /** This page's own address, where provider pages and emailed links come back to. */
  readonly selfURL?: string | undefined
  /** What went wrong before a redirect back here, such as while connecting an account. */
  readonly error?: FlowError | null | undefined
}): ReactNode {
  const { features } = useAuthUI()
  const { session, selfURL, account } = props
  const show = accountSections(features, account)
  return (
    <>
      {props.error ? <Messages error={props.error} notice={null} /> : null}
      <ProfileSettings user={session.user} />
      {show.changeEmail ? (
        <ChangeEmail requirePassword={show.askPassword} callbackURL={selfURL} />
      ) : null}
      {show.password === 'change' ? <ChangePassword /> : null}
      {show.password === 'set' ? <SetPassword /> : null}
      {show.twoFactor ? (
        <TwoFactorSetup
          enabled={session.user.twoFactorEnabled === true}
          requirePassword={show.askPassword}
          renderQr={account?.renderQr}
        />
      ) : null}
      {show.passkeys ? <Passkeys /> : null}
      <Sessions currentSessionId={session.session.id} />
      {show.providers ? <LinkedAccounts providers={show.providers} callbackURL={selfURL} /> : null}
      {show.apiKeys ? <ApiKeys /> : null}
      {show.deleteAccount ? <DeleteAccount requirePassword={show.askPassword} /> : null}
    </>
  )
}
