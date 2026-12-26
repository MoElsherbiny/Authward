import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type InputSignal,
  input,
  type OutputEmitterRef,
  output,
  type Signal,
} from '@angular/core'
import {
  type ProviderOption,
  providerIcon,
  type SignInMethod,
  type SignInOptionsFlow,
  signInMethods,
} from '@authward/ui-core'
import { Messages } from '../bits'
import { Button } from '../button'
import { Screen } from '../context'
import { CONTENTS } from '../host'
import { flowState } from '../use-flow'
import { MagicLink } from './email'
import { EmailOtp, PhoneOtp } from './one-time-code'
import { Sso } from './sso'

/**
 * The one-press ways to sign in: social providers, then a passkey. One Tap has no button of its
 * own, but its error shows here too.
 */
@Component({
  selector: 'ag-provider-buttons',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Messages],
  template: `@if (ui().features.providers.length > 0 || offerPasskey() || state().error) {<div class="ag-providers"><ag-messages [error]="state().error" [notice]="null" />@for (provider of ui().features.providers; track provider.id) {<button agButton type="button" [variant]="'secondary'" [busy]="pending(provider.id)" [disabled]="busy()" (click)="go(provider.id)">@if (icon(provider); as src) {<img class="ag-icon" [attr.src]="src" alt="" />}{{ t('actions.continueWith', { provider: provider.label }) }}</button>}@if (offerPasskey()) {<button agButton type="button" [variant]="'secondary'" [busy]="pending('passkey')" [disabled]="busy()" (click)="flow().passkey()">{{ t('actions.usePasskey') }}</button>}</div>}`,
})
export class ProviderButtons extends Screen {
  readonly flow: InputSignal<SignInOptionsFlow> = input.required<SignInOptionsFlow>()
  /** Offer the passkey button, which only signs in people who have one. */
  readonly offerPasskey: InputSignal<boolean | undefined> = input<boolean | undefined>()
  protected readonly state: Signal<ReturnType<SignInOptionsFlow['get']>> = flowState(this.flow)

  protected busy(): boolean {
    return this.state().status === 'submitting'
  }

  protected pending(id: string): boolean {
    return this.busy() && this.state().values.pending === id
  }

  protected icon(provider: ProviderOption): string | null {
    return providerIcon(provider)
  }

  protected async go(id: string): Promise<void> {
    const url = await this.flow().social(id)
    if (url) this.ui().navigate(url)
  }
}

/** Buttons for the other ways to sign in that are on, each with a form of its own. */
@Component({
  selector: 'ag-method-buttons',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button],
  template: `@if (methods().length > 0) {<div class="ag-providers">@for (method of methods(); track method.id) {<button agButton type="button" [variant]="'secondary'" (click)="picked.emit(method.id)">{{ t(method.label) }}</button>}</div>}`,
})
export class MethodButtons extends Screen {
  readonly picked: OutputEmitterRef<SignInMethod> = output<SignInMethod>()
  protected readonly methods: Signal<ReturnType<typeof signInMethods>> = computed(() =>
    signInMethods(this.ui().features),
  )
}

/** The form of the way to sign in someone picked, with a way back. */
@Component({
  selector: 'ag-method-screen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [EmailOtp, MagicLink, PhoneOtp, Sso],
  template: `@switch (method()) {
    @case ('magic-link') {<ag-magic-link [email]="email()" [canGoBack]="true" (back)="back.emit()" />}
    @case ('email-code') {<ag-email-otp [email]="email()" [canGoBack]="true" (back)="back.emit()" (signedIn)="signedIn.emit()" />}
    @case ('phone-code') {<ag-phone-otp [canGoBack]="true" (back)="back.emit()" (signedIn)="signedIn.emit()" />}
    @default {<ag-sso [email]="email()" [canGoBack]="true" (back)="back.emit()" />}
  }`,
})
export class MethodScreen extends Screen {
  readonly method: InputSignal<SignInMethod> = input.required<SignInMethod>()
  readonly email: InputSignal<string> = input.required<string>()
  readonly back: OutputEmitterRef<void> = output<void>()
  readonly signedIn: OutputEmitterRef<void> = output<void>()
}
