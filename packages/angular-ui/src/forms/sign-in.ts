import {
  afterNextRender,
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  type InputSignal,
  input,
  type OutputEmitterRef,
  output,
  type Signal,
  signal,
  untracked,
  type WritableSignal,
} from '@angular/core'
import {
  type FlowError,
  type OneTapSettings,
  type SignInFlow,
  type SignInMethod,
  type SignInOptionsFlow,
  settingsKey,
  signInFlow,
  signInOptionsFlow,
  type TwoFactorData,
} from '@authward/ui-core'
import { Messages, NavLink } from '../bits'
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

const PASSWORD_FORM = `<form agForm (sent)="flow().submit()"><ag-messages [error]="state().error" [notice]="state().notice" />@if (canResend()) {<ag-resend-button [label]="t('actions.resendVerification')" [resendIn]="state().resendIn" [busy]="busy()" (pressed)="flow().resendVerification()" />}<ag-field [label]="t(username() ? 'labels.emailOrUsername' : 'labels.email')" [type]="username() ? 'text' : 'email'" name="email" [autocomplete]="offerPasskey() ? 'username webauthn' : 'username'" inputmode="email" [value]="state().values.email" (valueChange)="flow().setField('email', $event)" [error]="state().fieldErrors.email" /><ag-field [label]="t('labels.password')" type="password" name="password" autocomplete="current-password" [value]="state().values.password" (valueChange)="flow().setField('password', $event)" [error]="state().fieldErrors.password" /><div class="ag-row"><ag-nav-link [href]="ui().links.forgotPassword" [label]="t('actions.forgotPassword')" /></div><button agButton [busy]="busy()">{{ t('actions.signIn') }}</button></form>`

const CHOOSER = `<ag-card [title]="t('titles.signIn')" step="credentials"><div [attr.class]="cx('form')">@if (!ui().features.password) {<ag-messages [error]="state().error" [notice]="state().notice" />}<ag-provider-buttons [flow]="options()" [offerPasskey]="offerPasskey()" />@if (ui().features.password && hasButtons()) {<p [attr.class]="cx('divider')">{{ t('labels.or') }}</p>}@if (ui().features.password) {${PASSWORD_FORM}}<ag-method-buttons (picked)="method.set($event)" />@if (!ui().features.password || ui().features.signUp) {<ag-nav-link [href]="ui().links.signUp" [label]="t('actions.noAccount')" />}</div></ag-card>`

/**
 * Sign-in with everything the server has on: social providers, a passkey, the password, a link or
 * code by email, a code by text message and single sign-on. The two-factor step follows
 * whichever way someone picked, when their account has it on.
 */
@Component({
  selector: 'ag-sign-in',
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
    TwoFactor,
  ],
  template: `@if (challenge(); as challenge) {<ag-two-factor [challenge]="challenge" [canCancel]="true" [offerTrustDevice]="offerTrustDevice()" (signedIn)="signedIn.emit()" (cancelled)="restart()" />} @else if (state().step === 'done' || other().step === 'done') {<ag-card [title]="t('titles.done')" step="done" />} @else if (method(); as picked) {<ag-method-screen [method]="picked" [email]="state().values.email" (back)="method.set(null)" (signedIn)="signedIn.emit()" />} @else {${CHOOSER}}`,
})
export class SignIn extends Screen {
  /** Offer "trust this device" on the two-factor step. Default: when the server can. */
  readonly offerTrustDevice: InputSignal<boolean | undefined> = input<boolean | undefined>()
  /** The address to start with, such as `route.email`. */
  readonly email: InputSignal<string | null | undefined> = input<string | null | undefined>()
  /** An error to start with, such as `route.error` after a redirect. */
  readonly error: InputSignal<FlowError | null | undefined> = input<FlowError | null | undefined>()
  /**
   * Shows Google One Tap while the form shows. Off by default. Give it your Google client id, the
   * same one `google()` has on the server.
   */
  readonly oneTap: InputSignal<OneTapSettings | undefined> = input<OneTapSettings | undefined>()
  /** Fires once the user is signed in, such as to navigate away. */
  readonly signedIn: OutputEmitterRef<void> = output<void>()
  protected readonly flow: Signal<SignInFlow> = keyedFlow(
    () => [...this.settings(), this.error()],
    () => {
      const { client, callbackURL, features } = this.ui()
      return signInFlow(client, {
        callbackURL,
        email: this.email(),
        error: this.error(),
        username: features.username,
      })
    },
  )
  protected readonly state: Signal<ReturnType<SignInFlow['get']>> = flowState(this.flow)
  protected readonly options: Signal<SignInOptionsFlow> = keyedFlow(
    () => this.settings(),
    () => {
      const { client, callbackURL, errorCallbackURL, passkey } = this.ui()
      return signInOptionsFlow(client, { callbackURL, errorCallbackURL, passkey: passkey.signIn })
    },
  )
  protected readonly other: Signal<ReturnType<SignInOptionsFlow['get']>> = flowState(this.options)
  protected readonly challenge: Signal<TwoFactorData | null> = computed(
    () => this.state().data ?? this.other().data,
  )
  protected readonly method: WritableSignal<SignInMethod | null> = signal(null)
  protected readonly offerPasskey: Signal<boolean> = computed(
    () => this.ui().features.passkey && this.ui().passkey.signIn !== undefined,
  )

  constructor() {
    super()
    onDone(this.state, () => this.signedIn.emit())
    onDone(this.other, () => this.signedIn.emit())
    // Offers passkeys in the email field's autofill while the form shows.
    afterNextRender(() => {
      if (this.offerPasskey()) void this.options().autofill()
    })
    // Shows Google One Tap while the form shows. Equal settings that only look new don't prompt again.
    const oneTapKey = computed(() => settingsKey(this.oneTap()))
    afterRenderEffect((onCleanup) => {
      oneTapKey()
      const [options, flow] = [this.options(), this.flow()]
      onCleanup(untracked(() => options.oneTap(this.oneTap(), flow)))
    })
  }

  private settings(): readonly unknown[] {
    const { callbackURL, errorCallbackURL, features } = this.ui()
    return [this.email(), callbackURL, errorCallbackURL, features]
  }

  protected busy(): boolean {
    return this.state().status === 'submitting'
  }

  protected username(): boolean {
    return this.ui().features.username
  }

  protected canResend(): boolean {
    return this.state().resendIn > 0 || (this.state().error !== null && this.flow().canResend())
  }

  protected hasButtons(): boolean {
    return this.ui().features.providers.length > 0 || this.offerPasskey()
  }

  protected restart(): void {
    this.flow().restart()
    this.options().reset()
  }
}
