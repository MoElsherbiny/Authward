import { NgTemplateOutlet } from '@angular/common'
import {
  ChangeDetectionStrategy,
  Component,
  type InputSignal,
  input,
  type Signal,
  type TemplateRef,
} from '@angular/core'
import { type SetupMethod, type TwoFactorSetupFlow, twoFactorSetupFlow } from '@authward/ui-core'
import { Messages } from '../bits'
import { Button } from '../button'
import { Card } from '../card'
import { Screen } from '../context'
import { Field } from '../field'
import { Form } from '../form'
import { CONTENTS } from '../host'
import { CopyButton } from '../list-parts'
import { flowState, keyedFlow } from '../use-flow'

const CANCEL = `<button agButton type="button" [variant]="'secondary'" (click)="flow().cancel()">{{ t('actions.cancel') }}</button>`

const BACKUP = `<ag-card [title]="t('titles.backupCodes')" [subtitle]="t('hints.backupCodes')" step="backup"><div [attr.class]="cx('form')"><ul class="ag-codes" [attr.aria-label]="t('titles.backupCodes')">@for (value of codes(); track value) {<li>{{ value }}</li>}</ul><ag-copy-button [text]="codes().join('\\n')" /><button agButton type="button" (click)="flow().finish()">{{ t('actions.done') }}</button></div></ag-card>`

const SCAN = `<ag-card [title]="t('titles.scan')" [subtitle]="t('hints.scan', { digits: digits() })" step="scan"><form agForm (sent)="confirm()"><ag-messages [error]="state().error" [notice]="null" />@if (state().data?.totpURI; as uri) {@if (qr(); as qr) {<ng-container *ngTemplateOutlet="qr; context: { $implicit: uri }" />}}@if (state().data?.secret; as secret) {<p [attr.class]="cx('hint')">{{ t('labels.manualKey') + ': ' }}<span class="ag-secret">{{ secret }}</span></p>}<ag-field [label]="t('labels.code')" name="code" autocomplete="one-time-code" inputmode="numeric" [code]="true" [maxlength]="digits()" [autofocus]="true" [value]="state().values.code" (valueChange)="flow().setField('code', $event)" [error]="state().fieldErrors.code" /><button agButton [busy]="busy()">{{ t('actions.verify') }}</button>${CANCEL}</form></ag-card>`

const PASSWORD = `<ag-card [title]="t('titles.twoFactorSetup')" [subtitle]="t('hints.confirmPassword')" [step]="state().step"><form agForm (sent)="submitPassword()"><ag-messages [error]="state().error" [notice]="null" /><ag-field [label]="t('labels.password')" type="password" name="password" autocomplete="current-password" [autofocus]="true" [value]="state().values.password" (valueChange)="flow().setField('password', $event)" [error]="state().fieldErrors.password" /><button agButton [busy]="busy()">{{ t('actions.continue') }}</button>${CANCEL}</form></ag-card>`

const OVERVIEW = `<ag-card [title]="t('titles.twoFactorSetup')" [step]="state().step"><div [attr.class]="cx('form')"><ag-messages [error]="state().error" [notice]="state().notice" /><p class="ag-row"><span [attr.class]="cx('label')">{{ t('titles.twoFactorSetup') }}</span><span class="ag-badge">{{ t(on() ? 'labels.twoFactorOn' : 'labels.twoFactorOff') }}</span></p>@if (on()) {<button agButton type="button" [variant]="'secondary'" [busy]="busy()" (click)="flow().start('regenerate')">{{ t('actions.regenerateCodes') }}</button><button agButton type="button" [variant]="'danger'" [disabled]="busy()" (click)="flow().start('disable')">{{ t('actions.disableTwoFactor') }}</button>} @else {<button agButton type="button" [busy]="busy()" (click)="flow().start('enable', method())">{{ t('actions.enableTwoFactor') }}</button>}</div></ag-card>`

/**
 * Turns two-step verification on and off and makes new backup codes. Every change asks
 * for the password first, or for a second factor from people without one. The setup key and backup codes live only in memory and are
 * dropped as soon as the person leaves the step.
 */
@Component({
  selector: 'ag-two-factor-setup',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Card, CopyButton, Field, Form, Messages, NgTemplateOutlet],
  template: `@if (state().step === 'backup') {${BACKUP}} @else if (state().step === 'scan') {${SCAN}} @else if (asksPassword()) {${PASSWORD}} @else {${OVERVIEW}}`,
})
export class TwoFactorSetup extends Screen {
  /** Whether two-step verification is already on for this user. */
  readonly enabled: InputSignal<boolean> = input.required<boolean>()
  /** Ask for the password first. Default: unless the server said the user has none. */
  readonly requirePassword: InputSignal<boolean | undefined> = input<boolean | undefined>()
  /** The method to turn on. Default: an authenticator app (`totp`). */
  readonly method: InputSignal<SetupMethod | undefined> = input<SetupMethod | undefined>()
  /**
   * Draws the QR code for the `otpauth://` link with the library of your choice. The
   * template gets the link as its implicit value. Without it, people type the setup key.
   */
  readonly qr: InputSignal<TemplateRef<{ $implicit: string }> | undefined> = input<
    TemplateRef<{ $implicit: string }> | undefined
  >()
  protected readonly flow: Signal<TwoFactorSetupFlow> = keyedFlow(
    () => [this.enabled(), this.asks()],
    () => {
      const requirePassword = this.asks()
      return twoFactorSetupFlow(this.ui().client, { enabled: this.enabled(), requirePassword })
    },
  )
  protected readonly state: Signal<ReturnType<TwoFactorSetupFlow['get']>> = flowState(this.flow)

  private asks(): boolean {
    return this.requirePassword() ?? this.ui().features.hasPassword !== false
  }

  protected busy(): boolean {
    return this.state().status === 'submitting'
  }

  protected digits(): number {
    return this.state().data?.digits ?? 6
  }

  protected codes(): readonly string[] {
    return this.state().data?.backupCodes ?? []
  }

  protected on(): boolean {
    return this.state().step === 'on'
  }

  protected asksPassword(): boolean {
    const step = this.state().step
    return step === 'enable' || step === 'disable' || step === 'regenerate'
  }

  protected confirm(): void {
    void this.flow().confirm()
  }

  protected submitPassword(): void {
    void this.flow().submitPassword()
  }
}
