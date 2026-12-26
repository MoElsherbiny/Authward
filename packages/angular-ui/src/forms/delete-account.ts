import {
  ChangeDetectionStrategy,
  Component,
  type InputSignal,
  input,
  type Signal,
} from '@angular/core'
import { type DeleteAccountFlow, deleteAccountFlow } from '@authward/ui-core'
import { Messages, NavLink } from '../bits'
import { Button } from '../button'
import { Card } from '../card'
import { Screen } from '../context'
import { Field } from '../field'
import { Form } from '../form'
import { CONTENTS } from '../host'
import { flowState, keyedFlow } from '../use-flow'

type Values = Readonly<Record<string, string | number>>

/**
 * Deletes the account after the user types a confirmation word, and the password when
 * asked. When the server emails a link first, the screen says so and nothing is deleted yet.
 */
@Component({
  selector: 'ag-delete-account',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Card, Field, Form, Messages, NavLink],
  template: `@switch (state().step) {
    @case ('sent') {<ag-card [title]="t('titles.checkEmail')" step="sent"><ag-messages [error]="null" [notice]="state().notice" /></ag-card>}
    @case ('deleted') {<ag-card [title]="t('titles.accountDeleted')" step="deleted"><ag-nav-link [href]="afterDeleteURL() ?? ui().links.signIn" [label]="t('actions.back')" /></ag-card>}
    @case ('scheduled') {<ag-card [title]="t('titles.deletionScheduled')" [subtitle]="t('notices.deleteScheduled')" step="scheduled"><ag-nav-link [href]="afterDeleteURL() ?? ui().links.signIn" [label]="t('actions.back')" /></ag-card>}
    @default {<ag-card [title]="t('titles.deleteAccount')" [subtitle]="t('hints.deleteAccount', word())" step="form"><form agForm (sent)="submit()"><ag-messages [error]="state().error" [notice]="null" />@if (requirePassword()) {<ag-field [label]="t('labels.password')" type="password" name="password" autocomplete="current-password" [value]="state().values.password" (valueChange)="flow().setField('password', $event)" [error]="state().fieldErrors.password" />}<ag-field [label]="t('labels.confirmation')" name="confirmation" autocomplete="off" [value]="state().values.confirmation" (valueChange)="flow().setField('confirmation', $event)" [error]="state().fieldErrors.confirmation" [errorValues]="word()" /><button agButton [variant]="'danger'" [busy]="state().status === 'submitting'">{{ t('actions.deleteAccount') }}</button></form></ag-card>}
  }`,
})
export class DeleteAccount extends Screen {
  /** Ask for the current password. Leave off for accounts that sign in without one. */
  readonly requirePassword: InputSignal<boolean | undefined> = input<boolean | undefined>()
  /** The word people type to confirm. Default: `DELETE`. */
  readonly confirmWord: InputSignal<string | undefined> = input<string | undefined>()
  /** Where the approval link lands. Default: the provider's `callbackURL`. */
  readonly callbackURL: InputSignal<string | undefined> = input<string | undefined>()
  /** Where to send people after the account is gone. Default: the sign-in link. */
  readonly afterDeleteURL: InputSignal<string | undefined> = input<string | undefined>()
  protected readonly flow: Signal<DeleteAccountFlow> = keyedFlow(
    () => [this.requirePassword(), this.confirmWord(), this.callbackURL() ?? this.ui().callbackURL],
    () => {
      const { client, callbackURL } = this.ui()
      return deleteAccountFlow(client, {
        requirePassword: this.requirePassword(),
        confirmWord: this.confirmWord(),
        callbackURL: this.callbackURL() ?? callbackURL,
      })
    },
  )
  protected readonly state: Signal<ReturnType<DeleteAccountFlow['get']>> = flowState(this.flow)

  protected word(): Values {
    return { word: this.flow().confirmWord }
  }

  protected submit(): void {
    void this.flow().submit()
  }
}
