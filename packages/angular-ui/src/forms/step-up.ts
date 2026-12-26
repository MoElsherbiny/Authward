import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  type ElementRef,
  type InputSignal,
  inject,
  input,
  type OutputEmitterRef,
  output,
  type Signal,
  viewChild,
} from '@angular/core'
import {
  type ConfirmPasswordFlow,
  canConfirmPassword,
  confirmPasswordFlow,
  type StepUpFlow,
  type StepUpNeed,
  stepUpFlow,
} from '@authward/ui-core'
import { Messages, NavLink } from '../bits'
import { Button } from '../button'
import { Card } from '../card'
import { Screen } from '../context'
import { Field } from '../field'
import { Form } from '../form'
import { CONTENTS } from '../host'
import { ResendButton } from '../links'
import { flowState, follow, onDone } from '../use-flow'

/**
 * Asks for the second factor again before a sensitive change. The provider shows it by itself
 * when the server wants a confirmation, so place it only on a page of your own.
 */
@Component({
  selector: 'ag-step-up',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Card, Field, Form, Messages, ResendButton],
  template: `<ag-card [title]="t('titles.stepUp')" [subtitle]="t('hints.stepUp')" step="step-up"><form agForm (sent)="flow.submit()"><ag-messages [error]="state().error" [notice]="state().notice" /><ag-field [label]="t('labels.code')" autocomplete="one-time-code" inputmode="text" [value]="state().values.code" (valueChange)="flow.setField('code', $event)" [error]="state().fieldErrors.code" [maxlength]="40" [code]="true" [autofocus]="true" /><button agButton [busy]="busy()">{{ t('actions.confirm') }}</button><ag-resend-button [label]="t('actions.sendEmailCode')" [resendIn]="state().resendIn" [busy]="busy()" (pressed)="flow.sendCode('email-otp')" />@if (ui().features.phoneCode) {<ag-resend-button [label]="t('actions.sendTextCode')" [resendIn]="state().resendIn" [busy]="busy()" (pressed)="flow.sendCode('sms')" />}@if (ui().features.passkey && ui().passkey.signIn) {<button agButton type="button" [variant]="'secondary'" [disabled]="busy()" (click)="flow.passkey()">{{ t('actions.usePasskey') }}</button>}<button agButton type="button" [variant]="'secondary'" (click)="cancelled.emit()">{{ t('actions.cancel') }}</button></form></ag-card>`,
})
export class StepUp extends Screen {
  /** Fires once the person confirmed it's them. */
  readonly confirmed: OutputEmitterRef<void> = output<void>()
  /** Fires when they give up. */
  readonly cancelled: OutputEmitterRef<void> = output<void>()
  protected readonly flow: StepUpFlow = stepUpFlow(this.ui().client, {
    passkey: this.ui().passkey.signIn,
  })
  protected readonly state: Signal<ReturnType<StepUpFlow['get']>> = flowState(this.flow)

  constructor() {
    super()
    onDone(this.state, () => this.confirmed.emit())
  }

  protected busy(): boolean {
    return this.state().status === 'submitting'
  }
}

/** Asks for the password again, with a link to sign in some other way. */
@Component({
  selector: 'ag-confirm-password',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Card, Field, Form, Messages, NavLink],
  template: `<ag-card [title]="t('titles.stepUp')" [subtitle]="t('hints.confirmPassword')" step="confirm-password"><form agForm (sent)="flow.submit()"><ag-messages [error]="state().error" [notice]="null" /><ag-field [label]="t('labels.password')" type="password" name="password" autocomplete="current-password" [autofocus]="true" [value]="state().values.password" (valueChange)="flow.setField('password', $event)" [error]="state().fieldErrors.password" /><button agButton [busy]="state().status === 'submitting'">{{ t('actions.confirm') }}</button><ag-nav-link [href]="ui().links.reauthenticate ?? ui().links.signIn" [label]="t('actions.signIn')" /><button agButton type="button" [variant]="'secondary'" (click)="cancelled.emit()">{{ t('actions.cancel') }}</button></form></ag-card>`,
})
export class ConfirmPassword extends Screen {
  readonly confirmed: OutputEmitterRef<void> = output<void>()
  readonly cancelled: OutputEmitterRef<void> = output<void>()
  protected readonly flow: ConfirmPasswordFlow = confirmPasswordFlow(this.ui().client)
  protected readonly state: Signal<ReturnType<ConfirmPasswordFlow['get']>> = flowState(this.flow)

  constructor() {
    super()
    onDone(this.state, () => this.confirmed.emit())
  }
}

/** A native modal dialog, which keeps focus inside and gives it back when it closes. */
@Component({
  selector: 'ag-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  template: `<dialog #dialog [attr.class]="cx('dialog')" [attr.aria-label]="label()" (cancel)="cancel($event)"><ng-content /></dialog>`,
})
export class Dialog extends Screen {
  readonly label: InputSignal<string> = input.required<string>()
  readonly closed: OutputEmitterRef<void> = output<void>()
  private readonly dialog: Signal<ElementRef<HTMLDialogElement> | undefined> =
    viewChild<ElementRef<HTMLDialogElement>>('dialog')

  constructor() {
    super()
    let element: HTMLDialogElement | undefined
    afterNextRender(() => {
      element = this.dialog()?.nativeElement
      element?.showModal?.()
    })
    // Closed before it goes away, so the browser gives focus back to where it was.
    inject(DestroyRef).onDestroy(() => element?.close?.())
  }

  protected cancel(event: Event): void {
    event.preventDefault()
    this.closed.emit()
  }
}

/** The prompt the provider shows while a call waits for a confirmation. */
@Component({
  selector: 'ag-step-up-prompt',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Card, ConfirmPassword, Dialog, NavLink, StepUp],
  template: `@if (need(); as need) {<ag-dialog [label]="t(need === 'code' || asksPassword() ? 'titles.stepUp' : 'titles.reauthenticate')" (closed)="cancel()">@if (need === 'code') {<ag-step-up (confirmed)="ui().stepUp.confirmed()" (cancelled)="cancel()" />} @else if (asksPassword()) {<ag-confirm-password (confirmed)="ui().stepUp.confirmed()" (cancelled)="cancel()" />} @else {<ag-card [title]="t('titles.reauthenticate')" [subtitle]="t('hints.reauthenticate')" step="sign-in"><div [attr.class]="cx('form')"><ag-nav-link [href]="ui().links.reauthenticate ?? ui().links.signIn" [label]="t('actions.signIn')" /><button agButton type="button" [variant]="'secondary'" (click)="cancel()">{{ t('actions.cancel') }}</button></div></ag-card>}</ag-dialog>}`,
})
export class StepUpPrompt extends Screen {
  protected readonly need: Signal<StepUpNeed | null> = follow(computed(() => this.ui().stepUp.need))

  protected asksPassword(): boolean {
    return canConfirmPassword(this.ui().features)
  }

  protected cancel(): void {
    this.ui().stepUp.cancel()
  }
}
