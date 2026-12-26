import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type InputSignal,
  input,
  type Signal,
} from '@angular/core'
import {
  type ForgotPasswordFlow,
  forgotPasswordFlow,
  type ResetPasswordFlow,
  resetPasswordFlow,
} from '@authward/ui-core'
import { Messages, NavLink, StrengthMeter } from '../bits'
import { Button } from '../button'
import { Card } from '../card'
import { Screen } from '../context'
import { Field } from '../field'
import { Form } from '../form'
import { CONTENTS } from '../host'
import { flowState, keyedFlow } from '../use-flow'

const IMPORTS = [Button, Card, Field, Form, Messages, NavLink]

/** Asks for a reset link. The confirmation never says whether the account exists. */
@Component({
  selector: 'ag-forgot-password',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: IMPORTS,
  template: `@if (state().step === 'sent') {<ag-card [title]="t('titles.checkEmail')" step="sent"><ag-messages [error]="null" [notice]="state().notice" /><ag-nav-link [href]="ui().links.signIn" [label]="t('actions.back')" /></ag-card>} @else {<ag-card [title]="t('titles.forgotPassword')" step="request"><form agForm (sent)="submit()"><ag-messages [error]="state().error" [notice]="null" /><ag-field [label]="t('labels.email')" type="email" name="email" autocomplete="email" inputmode="email" [value]="state().values.email" (valueChange)="flow().setField('email', $event)" [error]="state().fieldErrors.email" /><button agButton [busy]="state().status === 'submitting'">{{ t('actions.resetPassword') }}</button><ag-nav-link [href]="ui().links.signIn" [label]="t('actions.back')" /></form></ag-card>}`,
})
export class ForgotPassword extends Screen {
  /** Your reset page, where the emailed link lands. Default: the provider's `callbackURL`. */
  readonly resetURL: InputSignal<string | undefined> = input<string | undefined>()
  /** The address to start with, such as `route.email`. */
  readonly email: InputSignal<string | null | undefined> = input<string | null | undefined>()
  protected readonly flow: Signal<ForgotPasswordFlow> = keyedFlow(
    () => [this.resetURL() ?? this.ui().callbackURL, this.email()],
    () => {
      const callbackURL = this.resetURL() ?? this.ui().callbackURL
      return forgotPasswordFlow(this.ui().client, { callbackURL, email: this.email() })
    },
  )
  protected readonly state: Signal<ReturnType<ForgotPasswordFlow['get']>> = flowState(this.flow)

  protected submit(): void {
    void this.flow().submit()
  }
}

/** Sets a new password from a reset link. */
@Component({
  selector: 'ag-reset-password',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [...IMPORTS, StrengthMeter],
  template: `@switch (state().step) {
    @case ('invalid') {<ag-card [title]="t('titles.invalidLink')" [subtitle]="t('errors.linkExpired')" step="invalid"><ag-nav-link [href]="ui().links.forgotPassword" [label]="t('actions.resetPassword')" /></ag-card>}
    @case ('done') {<ag-card [title]="t('titles.resetPassword')" step="done"><ag-messages [error]="null" [notice]="state().notice" /><ag-nav-link [href]="ui().links.signIn" [label]="t('actions.signIn')" /></ag-card>}
    @default {<ag-card [title]="t('titles.resetPassword')" step="form"><form agForm (sent)="submit()"><ag-messages [error]="state().error" [notice]="null" /><ag-field [label]="t('labels.newPassword')" type="password" name="new-password" autocomplete="new-password" [value]="state().values.password" (valueChange)="flow().setField('password', $event)" [error]="state().fieldErrors.password" [errorValues]="{ min: ui().minPasswordLength }" />@if (state().values.password) {<ag-strength-meter [score]="strength().score" [label]="strength().label" />}<ag-field [label]="t('labels.confirmPassword')" type="password" name="confirm-password" autocomplete="new-password" [value]="state().values.confirmPassword" (valueChange)="flow().setField('confirmPassword', $event)" [error]="state().fieldErrors.confirmPassword" /><button agButton [busy]="state().status === 'submitting'">{{ t('actions.setPassword') }}</button></form></ag-card>}
  }`,
})
export class ResetPassword extends Screen {
  /** The token from the reset link, usually read from `?token=`. */
  readonly token: InputSignal<string | null | undefined> = input.required<
    string | null | undefined
  >()
  protected readonly flow: Signal<ResetPasswordFlow> = keyedFlow(
    () => [this.token(), this.ui().minPasswordLength],
    () => {
      const { client, minPasswordLength } = this.ui()
      return resetPasswordFlow(client, { token: this.token(), minPasswordLength })
    },
  )
  protected readonly state: Signal<ReturnType<ResetPasswordFlow['get']>> = flowState(this.flow)
  /** Reading the password makes the meter update as the user types. */
  protected readonly strength: Signal<ReturnType<ResetPasswordFlow['strength']>> = computed(() => {
    void this.state().values.password
    return this.flow().strength()
  })

  protected submit(): void {
    void this.flow().submit()
  }
}
