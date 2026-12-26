import {
  ChangeDetectionStrategy,
  Component,
  type InputSignal,
  input,
  type OutputEmitterRef,
  output,
  type Signal,
} from '@angular/core'
import { type SsoFlow, ssoFlow } from '@authward/ui-core'
import { Messages } from '../bits'
import { Button } from '../button'
import { Card } from '../card'
import { Screen } from '../context'
import { Field } from '../field'
import { Form } from '../form'
import { CONTENTS } from '../host'
import { LinkButton } from '../links'
import { flowState, keyedFlow } from '../use-flow'

/** Single sign-on: takes people to their company's sign-in page from their work email. */
@Component({
  selector: 'ag-sso',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Card, Field, Form, LinkButton, Messages],
  template: `@if (state().step === 'leaving') {<ag-card [title]="t('titles.redirecting')" step="leaving" />} @else {<ag-card [title]="t('titles.sso')" [subtitle]="t('hints.sso')" step="form"><form agForm (sent)="submit()"><ag-messages [error]="state().error" [notice]="null" /><ag-field [label]="t('labels.workEmail')" type="email" name="email" autocomplete="email" inputmode="email" [value]="state().values.email" (valueChange)="flow().setField('email', $event)" [error]="state().fieldErrors.email" /><button agButton [busy]="state().status === 'submitting'">{{ t('actions.continue') }}</button>@if (canGoBack()) {<ag-link-button [label]="t('actions.otherOptions')" (pressed)="back.emit()" />}</form></ag-card>}`,
})
export class Sso extends Screen {
  /** Fills in the email field. */
  readonly email: InputSignal<string | null | undefined> = input<string | null | undefined>()
  /** Show a way back to the other ways to sign in, which fires `back`. */
  readonly canGoBack: InputSignal<boolean | undefined> = input<boolean | undefined>()
  /** Fires when someone wants the other ways to sign in. */
  readonly back: OutputEmitterRef<void> = output<void>()
  protected readonly flow: Signal<SsoFlow> = keyedFlow(
    () => [this.email(), this.ui().callbackURL, this.ui().errorCallbackURL, this.ui().features.sso],
    () => {
      const { client, callbackURL, errorCallbackURL, features } = this.ui()
      const connections = features.sso
      const email = this.email()
      return ssoFlow(client, { callbackURL, errorCallbackURL, connections, email })
    },
  )
  protected readonly state: Signal<ReturnType<SsoFlow['get']>> = flowState(this.flow)

  protected async submit(): Promise<void> {
    const url = await this.flow().submit()
    if (url) this.ui().navigate(url)
  }
}
