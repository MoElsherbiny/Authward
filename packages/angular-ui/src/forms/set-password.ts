import { ChangeDetectionStrategy, Component, computed, type Signal } from '@angular/core'
import { type SetPasswordFlow, setPasswordFlow } from '@authward/ui-core'
import { Messages, StrengthMeter } from '../bits'
import { Button } from '../button'
import { Card } from '../card'
import { Screen } from '../context'
import { Field } from '../field'
import { Form } from '../form'
import { CONTENTS } from '../host'
import { flowState, keyedFlow } from '../use-flow'

/** Gives someone who signed up without a password their first one. */
@Component({
  selector: 'ag-set-password',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Card, Field, Form, Messages, StrengthMeter],
  template: `@if (state().step === 'done') {<ag-card [title]="t('titles.passwordSet')" step="done"><ag-messages [error]="null" [notice]="state().notice" /></ag-card>} @else {<ag-card [title]="t('titles.setPassword')" [subtitle]="t('hints.setPassword')" step="form"><form agForm (sent)="flow().submit()"><ag-messages [error]="state().error" [notice]="null" /><ag-field [label]="t('labels.newPassword')" type="password" name="new-password" autocomplete="new-password" [value]="state().values.newPassword" (valueChange)="flow().setField('newPassword', $event)" [error]="state().fieldErrors.newPassword" [errorValues]="{ min: ui().minPasswordLength }" />@if (state().values.newPassword) {<ag-strength-meter [score]="strength().score" [label]="strength().label" />}<ag-field [label]="t('labels.confirmPassword')" type="password" name="confirm-password" autocomplete="new-password" [value]="state().values.confirmPassword" (valueChange)="flow().setField('confirmPassword', $event)" [error]="state().fieldErrors.confirmPassword" /><button agButton [busy]="state().status === 'submitting'">{{ t('actions.choosePassword') }}</button></form></ag-card>}`,
})
export class SetPassword extends Screen {
  protected readonly flow: Signal<SetPasswordFlow> = keyedFlow(
    () => [this.ui().minPasswordLength],
    () => {
      const { client, minPasswordLength } = this.ui()
      return setPasswordFlow(client, { minPasswordLength })
    },
  )
  protected readonly state: Signal<ReturnType<SetPasswordFlow['get']>> = flowState(this.flow)
  /** Reading the password makes the meter update as the user types. */
  protected readonly strength: Signal<ReturnType<SetPasswordFlow['strength']>> = computed(() => {
    void this.state().values.newPassword
    return this.flow().strength()
  })
}
