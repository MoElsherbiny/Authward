import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type InputSignal,
  input,
  type Signal,
  type TemplateRef,
} from '@angular/core'
import {
  type AccountPageSettings,
  type AccountSections,
  type AuthPageSession,
  accountSections,
  type FlowError,
} from '@authward/ui-core'
import { Messages } from '../bits'
import { Screen } from '../context'
import { ChangeEmail, ChangePassword, ProfileSettings } from '../forms/account'
import { ApiKeys } from '../forms/api-keys'
import { DeleteAccount } from '../forms/delete-account'
import { Passkeys } from '../forms/passkeys'
import { LinkedAccounts, Sessions } from '../forms/sessions'
import { SetPassword } from '../forms/set-password'
import { TwoFactorSetup } from '../forms/two-factor-setup'
import { CONTENTS } from '../host'

/** Every account setting the server has on, in one column. */
@Component({
  selector: 'ag-account-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [
    ApiKeys,
    ChangeEmail,
    ChangePassword,
    DeleteAccount,
    LinkedAccounts,
    Messages,
    Passkeys,
    ProfileSettings,
    Sessions,
    SetPassword,
    TwoFactorSetup,
  ],
  template: `@if (error(); as error) {<ag-messages [error]="error" [notice]="null" />}<ag-profile-settings [user]="session().user" />@if (show().changeEmail) {<ag-change-email [requirePassword]="show().askPassword" [callbackURL]="selfURL()" />}@if (show().password === 'change') {<ag-change-password />}@if (show().password === 'set') {<ag-set-password />}@if (show().twoFactor) {<ag-two-factor-setup [enabled]="session().user.twoFactorEnabled === true" [requirePassword]="show().askPassword" [qr]="qr()" />}@if (show().passkeys) {<ag-passkeys />}<ag-sessions [currentSessionId]="session().session.id" />@if (show().providers; as providers) {<ag-linked-accounts [providers]="providers" [callbackURL]="selfURL()" />}@if (show().apiKeys) {<ag-api-keys />}@if (show().deleteAccount) {<ag-delete-account [requirePassword]="show().askPassword" />}`,
})
export class AccountPage extends Screen {
  readonly session: InputSignal<AuthPageSession> = input.required<AuthPageSession>()
  readonly account: InputSignal<AccountPageSettings | undefined> = input<
    AccountPageSettings | undefined
  >()
  /** Draws the QR code on the two-step setup screen. The link is the implicit value. */
  readonly qr: InputSignal<TemplateRef<{ $implicit: string }> | undefined> = input<
    TemplateRef<{ $implicit: string }> | undefined
  >()
  /** This page's own address, where provider pages and emailed links come back to. */
  readonly selfURL: InputSignal<string | undefined> = input<string | undefined>()
  /** What went wrong before a redirect back here, such as while connecting an account. */
  readonly error: InputSignal<FlowError | null | undefined> = input<FlowError | null | undefined>()
  protected readonly show: Signal<AccountSections> = computed(() =>
    accountSections(this.ui().features, this.account()),
  )
}
