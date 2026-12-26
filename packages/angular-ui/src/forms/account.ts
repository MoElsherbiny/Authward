import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type InputSignal,
  input,
  type Signal,
  signal,
  type WritableSignal,
} from '@angular/core'
import {
  type ChangeEmailFlow,
  type ChangePasswordFlow,
  changeEmailFlow,
  changePasswordFlow,
  type ProfileFlow,
  profileFlow,
} from '@authward/ui-core'
import { Messages, StrengthMeter } from '../bits'
import { Button } from '../button'
import { Card } from '../card'
import { Screen } from '../context'
import { Field } from '../field'
import { Form } from '../form'
import { CONTENTS } from '../host'
import { flowState, keyedFlow } from '../use-flow'

/** The signed-in user's current name and picture link. */
export interface ProfileUser {
  readonly name?: string | null
  readonly image?: string | null
}

/** Edits the user's name and picture link. Only `https` picture links are accepted. */
@Component({
  selector: 'ag-profile-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Card, Field, Form, Messages],
  template: `<ag-card [title]="t('titles.profile')" step="profile"><form agForm (sent)="submit()"><ag-messages [error]="state().error" [notice]="state().notice" /><ag-field [label]="t('labels.name')" name="name" autocomplete="name" [value]="state().values.name" (valueChange)="flow().setField('name', $event)" [error]="state().fieldErrors.name" /><ag-field [label]="t('labels.image')" name="image" autocomplete="photo" inputmode="text" [value]="state().values.image" (valueChange)="flow().setField('image', $event)" [error]="state().fieldErrors.image" /><button agButton [busy]="state().status === 'submitting'">{{ t('actions.save') }}</button></form></ag-card>`,
})
export class ProfileSettings extends Screen {
  readonly user: InputSignal<ProfileUser> = input.required<ProfileUser>()
  protected readonly flow: Signal<ProfileFlow> = keyedFlow(
    () => [this.user().name, this.user().image],
    () => {
      return profileFlow(this.ui().client, this.user())
    },
  )
  protected readonly state: Signal<ReturnType<ProfileFlow['get']>> = flowState(this.flow)

  protected submit(): void {
    void this.flow().submit()
  }
}

/** Changes the password. The current one is required, and every field is cleared after. */
@Component({
  selector: 'ag-change-password',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Card, Field, Form, Messages, StrengthMeter],
  template: `<ag-card [title]="t('titles.changePassword')" step="password"><form agForm (sent)="submit()"><ag-messages [error]="state().error" [notice]="state().notice" /><ag-field [label]="t('labels.currentPassword')" type="password" name="current-password" autocomplete="current-password" [value]="state().values.currentPassword" (valueChange)="flow().setField('currentPassword', $event)" [error]="state().fieldErrors.currentPassword" /><ag-field [label]="t('labels.newPassword')" type="password" name="new-password" autocomplete="new-password" [value]="state().values.newPassword" (valueChange)="flow().setField('newPassword', $event)" [error]="state().fieldErrors.newPassword" [errorValues]="{ min: ui().minPasswordLength }" />@if (state().values.newPassword) {<ag-strength-meter [score]="strength().score" [label]="strength().label" />}<ag-field [label]="t('labels.confirmPassword')" type="password" name="confirm-password" autocomplete="new-password" [value]="state().values.confirmPassword" (valueChange)="flow().setField('confirmPassword', $event)" [error]="state().fieldErrors.confirmPassword" /><label class="ag-check"><input type="checkbox" checked (change)="toggled($event)" />{{ t('labels.revokeOthers') }}</label><button agButton [busy]="state().status === 'submitting'">{{ t('actions.changePassword') }}</button></form></ag-card>`,
})
export class ChangePassword extends Screen {
  protected readonly flow: Signal<ChangePasswordFlow> = keyedFlow(
    () => [this.ui().minPasswordLength],
    () => {
      const { client, minPasswordLength } = this.ui()
      return changePasswordFlow(client, { minPasswordLength })
    },
  )
  protected readonly state: Signal<ReturnType<ChangePasswordFlow['get']>> = flowState(this.flow)
  protected readonly revokeOthers: WritableSignal<boolean> = signal(true)
  // Reading the password makes the meter update as the user types.
  protected readonly strength: Signal<ReturnType<ChangePasswordFlow['strength']>> = computed(() => {
    this.state().values.newPassword
    return this.flow().strength()
  })

  protected toggled(event: Event): void {
    this.revokeOthers.set((event.target as HTMLInputElement).checked)
  }

  protected submit(): void {
    void this.flow().submit({ revokeOtherSessions: this.revokeOthers() })
  }
}

/** Changes the sign-in email. The new address gets a link, and nothing changes until it's used. */
@Component({
  selector: 'ag-change-email',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Card, Field, Form, Messages],
  template: `@if (state().step === 'sent') {<ag-card [title]="t('titles.checkEmail')" step="sent"><ag-messages [error]="null" [notice]="state().notice" /></ag-card>} @else {<ag-card [title]="t('titles.changeEmail')" step="form"><form agForm (sent)="submit()"><ag-messages [error]="state().error" [notice]="null" /><ag-field [label]="t('labels.newEmail')" type="email" name="email" autocomplete="email" inputmode="email" [value]="state().values.newEmail" (valueChange)="flow().setField('newEmail', $event)" [error]="state().fieldErrors.newEmail" />@if (requirePassword()) {<ag-field [label]="t('labels.password')" type="password" name="password" autocomplete="current-password" [value]="state().values.password" (valueChange)="flow().setField('password', $event)" [error]="state().fieldErrors.password" />}<button agButton [busy]="state().status === 'submitting'">{{ t('actions.changeEmail') }}</button></form></ag-card>}`,
})
export class ChangeEmail extends Screen {
  /** Ask for the current password, when the server requires it. */
  readonly requirePassword: InputSignal<boolean | undefined> = input<boolean | undefined>()
  /** Where the confirmation link lands. Default: the provider's `callbackURL`. */
  readonly callbackURL: InputSignal<string | undefined> = input<string | undefined>()
  protected readonly flow: Signal<ChangeEmailFlow> = keyedFlow(
    () => [this.requirePassword(), this.callbackURL() ?? this.ui().callbackURL],
    () => {
      const { client, callbackURL } = this.ui()
      return changeEmailFlow(client, {
        requirePassword: this.requirePassword(),
        callbackURL: this.callbackURL() ?? callbackURL,
      })
    },
  )
  protected readonly state: Signal<ReturnType<ChangeEmailFlow['get']>> = flowState(this.flow)

  protected submit(): void {
    void this.flow().submit()
  }
}
