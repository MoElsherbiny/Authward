import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type InputSignal,
  input,
  type OutputEmitterRef,
  output,
  type Signal,
  signal,
  type WritableSignal,
} from '@angular/core'
import {
  type TwoFactorData,
  type TwoFactorFlow,
  type TwoFactorView,
  twoFactorFlow,
  twoFactorView,
} from '@authward/ui-core'
import { Messages, NavLink } from '../bits'
import { Button } from '../button'
import { Card } from '../card'
import { Screen } from '../context'
import { Field } from '../field'
import { Form } from '../form'
import { CONTENTS } from '../host'
import { LinkButton, ResendButton } from '../links'
import { flowState, keyedFlow, onDone } from '../use-flow'

/** The second step of a sign-in: an app code, a sent code, a passkey or a backup code. */
@Component({
  selector: 'ag-two-factor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Card, Field, Form, LinkButton, Messages, NavLink, ResendButton],
  template: `@if (state().step === 'done') {<ag-card [title]="t('titles.done')" step="done" />} @else {<ag-card [title]="t('titles.twoFactor')" [subtitle]="t('hints.' + view().method)" step="two-factor"><form agForm (sent)="submit()"><ag-messages [error]="state().error" [notice]="state().notice" />@if (!view().passkeyOnly) {@for (method of [view().method]; track method) {<ag-field [label]="t('methods.' + method)" [value]="state().values.code" (valueChange)="flow().setField('code', $event)" [error]="state().fieldErrors.code" autocomplete="one-time-code" [inputmode]="method === 'backup-code' ? 'text' : 'numeric'" [maxlength]="40" [code]="true" [autofocus]="true" />}}@if (view().trustDays > 0) {<label class="ag-check"><input type="checkbox" [checked]="trust()" (change)="trust.set(!trust())" />{{ t('labels.trustDevice', { count: view().trustDays }) }}</label>}<button agButton [busy]="busy()">{{ t(view().passkeyOnly ? 'actions.usePasskey' : 'actions.verify') }}</button>@if (view().sends) {<ag-resend-button [resendIn]="state().resendIn" [busy]="busy()" (pressed)="flow().sendCode()" />}@for (other of view().others; track other) {<ag-link-button [label]="t('methods.' + other)" (pressed)="flow().switchMethod(other)" />}@if (canCancel()) {<ag-link-button [label]="t('actions.back')" (pressed)="cancelled.emit()" />} @else {<ag-nav-link [href]="ui().links.signIn" [label]="t('actions.back')" />}</form></ag-card>}`,
})
export class TwoFactor extends Screen {
  /** The step to finish: a sign-in flow's `data`, or `route.challenge` after a redirect. */
  readonly challenge: InputSignal<TwoFactorData> = input.required<TwoFactorData>()
  /** Offer to go back to the first step, which fires `cancelled`. Without it, a link shows. */
  readonly canCancel: InputSignal<boolean | undefined> = input<boolean | undefined>()
  /** Offer "trust this device". Default: when the server can remember devices. */
  readonly offerTrustDevice: InputSignal<boolean | undefined> = input<boolean | undefined>()
  /** Fires once the user is signed in, such as to navigate away. */
  readonly signedIn: OutputEmitterRef<void> = output<void>()
  /** Fires when someone wants to go back to the first step. */
  readonly cancelled: OutputEmitterRef<void> = output<void>()
  protected readonly flow: Signal<TwoFactorFlow> = keyedFlow(
    () => [this.challenge()],
    () => {
      const { client, passkey } = this.ui()
      return twoFactorFlow(client, { challenge: this.challenge(), passkey: passkey.signIn })
    },
  )
  protected readonly state: Signal<ReturnType<TwoFactorFlow['get']>> = flowState(this.flow)
  protected readonly trust: WritableSignal<boolean> = signal(false)
  protected readonly view: Signal<TwoFactorView> = computed(() =>
    twoFactorView(this.state().data ?? this.challenge(), {
      canUsePasskey: this.ui().passkey.signIn !== undefined,
      trustDeviceDays: this.ui().features.trustDeviceDays,
      offerTrustDevice: this.offerTrustDevice(),
    }),
  )

  constructor() {
    super()
    onDone(this.state, () => this.signedIn.emit())
  }

  protected busy(): boolean {
    return this.state().status === 'submitting'
  }

  protected submit(): void {
    const flow = this.flow()
    void (this.view().passkeyOnly ? flow.passkey() : flow.submit(this.trust()))
  }
}
