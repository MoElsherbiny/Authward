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
  type SignInMethod,
  type SignInOptionsFlow,
  type SignUpFlow,
  signInOptionsFlow,
  signUpFlow,
} from '@authward/ui-core'
import { Messages, NavLink, StrengthMeter } from '../bits'
import { Button } from '../button'
import { Card } from '../card'
import { Screen } from '../context'
import { Field } from '../field'
import { Form } from '../form'
import { CONTENTS } from '../host'
import { ResendButton } from '../links'
import { flowState, keyedFlow, onDone } from '../use-flow'
import { MethodButtons, MethodScreen, ProviderButtons } from './sign-in-options'
import { TwoFactor } from './two-factor'

const FORM = `<form agForm (sent)="flow().submit()"><ag-messages [error]="state().error" [notice]="state().notice" /><ag-field [label]="t('labels.name')" name="name" autocomplete="name" [value]="state().values.name" (valueChange)="flow().setField('name', $event)" [error]="state().fieldErrors.name" />@if (ui().features.username) {<ag-field [label]="t('labels.username')" name="username" autocomplete="off" [value]="state().values.username" (valueChange)="flow().setField('username', $event)" [error]="state().fieldErrors.username" />}<ag-field [label]="t('labels.email')" type="email" name="email" autocomplete="email" inputmode="email" [value]="state().values.email" (valueChange)="flow().setField('email', $event)" [error]="state().fieldErrors.email" /><ag-field [label]="t('labels.password')" type="password" name="new-password" autocomplete="new-password" [value]="state().values.password" (valueChange)="flow().setField('password', $event)" [error]="state().fieldErrors.password" [errorValues]="{ min: ui().minPasswordLength }" />@if (state().values.password) {<ag-strength-meter [score]="strength().score" [label]="strength().label" />}@if (confirmPassword()) {<ag-field [label]="t('labels.confirmPassword')" type="password" name="confirm-password" autocomplete="new-password" [value]="state().values.confirmPassword" (valueChange)="flow().setField('confirmPassword', $event)" [error]="state().fieldErrors.confirmPassword" />}<button agButton [busy]="busy()">{{ t('actions.signUp') }}</button></form>`

const CHOOSER = `<ag-card [title]="t('titles.signUp')" step="form"><div [attr.class]="cx('form')"><ag-provider-buttons [flow]="options()" />@if (withForm() && ui().features.providers.length > 0) {<p [attr.class]="cx('divider')">{{ t('labels.or') }}</p>}@if (withForm()) {${FORM}}<ag-method-buttons (picked)="method.set($event)" /><ag-nav-link [href]="ui().links.signIn" [label]="t('actions.haveAccount')" /></div></ag-card>`

/** Sign-up with a provider, with a password and a strength meter, or by email or phone. */
@Component({
  selector: 'ag-sign-up',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [
    Button,
    Card,
    Field,
    Form,
    Messages,
    MethodButtons,
    MethodScreen,
    NavLink,
    ProviderButtons,
    ResendButton,
    StrengthMeter,
    TwoFactor,
  ],
  template: `@if (other().data; as challenge) {<ag-two-factor [challenge]="challenge" [canCancel]="true" (signedIn)="signedIn.emit()" (cancelled)="options().reset()" />} @else if (state().step === 'check-email') {<ag-card [title]="t('titles.checkEmail')" step="check-email"><div [attr.class]="cx('form')"><ag-messages [error]="state().error" [notice]="state().notice" /><ag-resend-button [resendIn]="state().resendIn" [busy]="busy()" (pressed)="flow().resend()" /><ag-nav-link [href]="ui().links.signIn" [label]="t('actions.signIn')" /></div></ag-card>} @else if (state().step === 'done') {<ag-card [title]="t('titles.done')" step="done"><ag-nav-link [href]="ui().links.signIn" [label]="t('actions.signIn')" /></ag-card>} @else if (state().step === 'signed-up') {<ag-card [title]="t('titles.signIn')" step="signed-up"><ag-nav-link [href]="ui().links.signIn" [label]="t('actions.signIn')" /></ag-card>} @else if (method(); as picked) {<ag-method-screen [method]="picked" [email]="state().values.email" (back)="method.set(null)" (signedIn)="signedIn.emit()" />} @else {${CHOOSER}}`,
})
export class SignUp extends Screen {
  /** Ask for the password twice. Default `true`. */
  readonly confirmPassword: InputSignal<boolean> = input(true)
  /** The address to start with, such as `route.email`. */
  readonly email: InputSignal<string | null | undefined> = input<string | null | undefined>()
  /** Fires once the user is signed in, such as to navigate away. */
  readonly signedIn: OutputEmitterRef<void> = output<void>()
  protected readonly flow: Signal<SignUpFlow> = keyedFlow(
    () => [...this.settings(), this.confirmPassword(), this.ui().minPasswordLength],
    () => {
      const { client, callbackURL, minPasswordLength, features } = this.ui()
      return signUpFlow(client, {
        callbackURL,
        minPasswordLength,
        confirmPassword: this.confirmPassword(),
        email: this.email(),
        username: features.username,
      })
    },
  )
  protected readonly state: Signal<ReturnType<SignUpFlow['get']>> = flowState(this.flow)
  protected readonly options: Signal<SignInOptionsFlow> = keyedFlow(
    () => this.settings(),
    () => {
      const { client, callbackURL, errorCallbackURL } = this.ui()
      return signInOptionsFlow(client, { callbackURL, errorCallbackURL })
    },
  )
  protected readonly other: Signal<ReturnType<SignInOptionsFlow['get']>> = flowState(this.options)
  protected readonly method: WritableSignal<SignInMethod | null> = signal(null)
  /** Reading the password makes the meter update as the user types. */
  protected readonly strength: Signal<ReturnType<SignUpFlow['strength']>> = computed(() => {
    void this.state().values.password
    return this.flow().strength()
  })

  constructor() {
    super()
    onDone(this.state, () => this.signedIn.emit())
    onDone(this.other, () => this.signedIn.emit())
  }

  private settings(): readonly unknown[] {
    const { callbackURL, errorCallbackURL, features } = this.ui()
    return [this.email(), callbackURL, errorCallbackURL, features]
  }

  protected busy(): boolean {
    return this.state().status === 'submitting'
  }

  protected withForm(): boolean {
    const { password, signUp } = this.ui().features
    return password && signUp
  }
}
