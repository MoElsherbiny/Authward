import {
  type AccountPageSettings,
  type AuthPageSession,
  accountSections,
  type FlowError,
} from '@authward/ui-core'
import h from '@solidjs/h'
import type { Element as SolidElement } from 'solid-js'
import { useAuthUI } from '../context'
import { ChangeEmail, ChangePassword, ProfileSettings } from '../forms/account'
import { ApiKeys } from '../forms/api-keys'
import { DeleteAccount } from '../forms/delete-account'
import { Passkeys } from '../forms/passkeys'
import { LinkedAccounts, Sessions } from '../forms/sessions'
import { SetPassword } from '../forms/set-password'
import { TwoFactorSetup } from '../forms/two-factor-setup'
import { Messages } from '../messages'

/** Settings for the account page, on top of what the server has turned on. */
export interface AccountPageOptions extends AccountPageSettings {
  /** Draws the QR code on the two-step setup screen. */
  readonly renderQr?: ((uri: string) => unknown) | undefined
}

/** Settings for {@link AccountPage}. */
export interface AccountPageProps {
  readonly session: AuthPageSession
  readonly account?: AccountPageOptions | undefined
  /** This page's own address, where provider pages and emailed links come back to. */
  readonly selfURL?: string | undefined
  /** What went wrong before a redirect back here, such as while connecting an account. */
  readonly error?: FlowError | null | undefined
}

/** Every account setting the server has on, in one column. */
export function AccountPage(props: AccountPageProps): SolidElement {
  const ui = useAuthUI()
  return (() => {
    const { session, selfURL, account, error } = props
    const show = accountSections(ui().features, account)
    const requirePassword = show.askPassword
    const { user } = session
    const enabled = user.twoFactorEnabled === true
    const sections: readonly (readonly [boolean, () => unknown])[] = [
      [Boolean(error), () => h(Messages, { error, notice: null })],
      [true, () => h(ProfileSettings, { user })],
      [show.changeEmail, () => h(ChangeEmail, { requirePassword, callbackURL: selfURL })],
      [show.password === 'change', () => h(ChangePassword, {})],
      [show.password === 'set', () => h(SetPassword, {})],
      [
        show.twoFactor,
        () => h(TwoFactorSetup, { enabled, requirePassword, renderQr: account?.renderQr }),
      ],
      [show.passkeys, () => h(Passkeys, {})],
      [true, () => h(Sessions, { currentSessionId: session.session.id })],
      [
        show.providers !== null,
        () => h(LinkedAccounts, { providers: show.providers ?? [], callbackURL: selfURL }),
      ],
      [show.apiKeys, () => h(ApiKeys, {})],
      [show.deleteAccount, () => h(DeleteAccount, { requirePassword })],
    ]
    return sections.filter(([on]) => on).map(([, section]) => section())
  }) as unknown as SolidElement
}
