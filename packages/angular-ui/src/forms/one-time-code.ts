import {
  ChangeDetectionStrategy,
  Component,
  Directive,
  type InputSignal,
  input,
  type OutputEmitterRef,
  output,
  type Signal,
} from '@angular/core'
import {
  type AuthUIValue,
  emailOtpFlow,
  type OneTimeCodeFlow,
  type OneTimeCodeWording,
  oneTimeCodeWording,
  phoneOtpFlow,
} from '@authward/ui-core'
import { Messages } from '../bits'
import { Button } from '../button'
import { Card } from '../card'
import { Screen } from '../context'
import { Field } from '../field'
import { Form } from '../form'
import { CONTENTS } from '../host'
import { LinkButton, ResendButton } from '../links'
import { flowState, keyedFlow, onDone } from '../use-flow'
import { TwoFactor } from './two-factor'

const IMPORTS = [Button, Card, Field, Form, LinkButton, Messages, ResendButton, TwoFactor]

const TEMPLATE = `@switch (state().step) {
    @case ('done') {<ag-card [title]="t('titles.done')" step="done" />}
    @case ('two-factor') {@if (state().data; as challenge) {<ag-two-factor [challenge]="challenge" [canCancel]="true" (signedIn)="signedIn.emit()" (cancelled)="flow().changeAddress()" />}}
    @case ('code') {<ag-card [title]="t(words.title)" [subtitle]="t(words.hint)" step="code"><form agForm (sent)="flow().verify()"><ag-messages [error]="state().error" [notice]="state().notice" /><ag-field [label]="t('labels.code')" autocomplete="one-time-code" inputmode="numeric" [value]="state().values.code" (valueChange)="flow().setField('code', $event)" [error]="state().fieldErrors.code" [maxlength]="40" [code]="true" [autofocus]="true" /><button agButton [busy]="busy()">{{ t('actions.verify') }}</button><ag-resend-button [resendIn]="state().resendIn" [busy]="busy()" (pressed)="flow().sendCode()" /><ag-link-button [label]="t(words.change)" (pressed)="flow().changeAddress()" /></form></ag-card>}
    @default {<ag-card [title]="t(words.title)" step="address"><form agForm (sent)="flow().sendCode()"><ag-messages [error]="state().error" [notice]="null" /><ag-field [label]="t(words.label)" [type]="words.type" [name]="words.name" [autocomplete]="words.type" [inputmode]="words.type" [value]="state().values.address" (valueChange)="flow().setField('address', $event)" [error]="state().fieldErrors.address" /><button agButton [busy]="busy()">{{ t('actions.sendCode') }}</button>@if (canGoBack()) {<ag-link-button [label]="t('actions.otherOptions')" (pressed)="back.emit()" />}</form></ag-card>}
  }`

/** What EmailOtp and PhoneOtp share. */
@Directive()
export abstract class OneTimeCodeScreen extends Screen {
  /** Fires once the user is signed in, such as to navigate away. */
  readonly signedIn: OutputEmitterRef<void> = output<void>()
  /** Show a way back to the other ways to sign in, which fires `back`. */
  readonly canGoBack: InputSignal<boolean | undefined> = input<boolean | undefined>()
  /** Fires when someone wants the other ways to sign in. */
  readonly back: OutputEmitterRef<void> = output<void>()
  protected abstract readonly words: OneTimeCodeWording
  protected readonly flow: Signal<OneTimeCodeFlow> = keyedFlow(
    () => [this.address()],
    () => {
      return this.create(this.ui())
    },
  )
  protected readonly state: Signal<ReturnType<OneTimeCodeFlow['get']>> = flowState(this.flow)

  constructor() {
    super()
    onDone(this.state, () => this.signedIn.emit())
  }

  protected abstract address(): string | null | undefined

  protected abstract create(ui: AuthUIValue): OneTimeCodeFlow

  protected busy(): boolean {
    return this.state().status === 'submitting'
  }
}

/** Sign in with a one-time code sent by email. Needs the `emailOTP` plugin. */
@Component({
  selector: 'ag-email-otp',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: IMPORTS,
  template: TEMPLATE,
})
export class EmailOtp extends OneTimeCodeScreen {
  /** Fills in the email field. */
  readonly email: InputSignal<string | null | undefined> = input<string | null | undefined>()
  protected readonly words: OneTimeCodeWording = oneTimeCodeWording.email

  protected address(): string | null | undefined {
    return this.email()
  }

  protected create(ui: AuthUIValue): OneTimeCodeFlow {
    return emailOtpFlow(ui.client, { address: this.email() })
  }
}

/** Sign in with a one-time code sent by text message. Needs the `phoneNumber` plugin. */
@Component({
  selector: 'ag-phone-otp',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: IMPORTS,
  template: TEMPLATE,
})
export class PhoneOtp extends OneTimeCodeScreen {
  protected readonly words: OneTimeCodeWording = oneTimeCodeWording.phone

  protected address(): string | null | undefined {
    return undefined
  }

  protected create(ui: AuthUIValue): OneTimeCodeFlow {
    return phoneOtpFlow(ui.client)
  }
}
