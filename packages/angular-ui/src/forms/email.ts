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
  type EmailLinkFlow,
  magicLinkFlow,
  verifyEmailFlow,
} from '@authward/ui-core'
import { Messages } from '../bits'
import { Button } from '../button'
import { Card } from '../card'
import { Screen } from '../context'
import { Field } from '../field'
import { Form } from '../form'
import { CONTENTS } from '../host'
import { LinkButton, ResendButton } from '../links'
import { flowState, keyedFlow } from '../use-flow'

const IMPORTS = [Button, Card, Field, Form, LinkButton, Messages, ResendButton]

const TEMPLATE = `<ag-card [title]="t(sent() ? 'titles.checkEmail' : titleKey)" [step]="state().step"><form agForm (sent)="submit()"><ag-messages [error]="state().error" [notice]="state().notice" /><ag-field [label]="t('labels.email')" type="email" name="email" autocomplete="email" inputmode="email" [value]="state().values.email" (valueChange)="flow().setField('email', $event)" [error]="state().fieldErrors.email" />@if (sent()) {<ag-resend-button [resendIn]="state().resendIn" [busy]="busy()" (pressed)="submit()" />} @else {<button agButton [busy]="busy()">{{ t('actions.sendLink') }}</button>}@if (canGoBack()) {<ag-link-button [label]="t('actions.otherOptions')" (pressed)="back.emit()" />}</form></ag-card>`

/** What MagicLink and VerifyEmail share. */
@Directive()
export abstract class EmailLinkScreen extends Screen {
  /** Fills in the email field, such as the address a sign-in just used. */
  readonly email: InputSignal<string | null | undefined> = input<string | null | undefined>()
  /** Show a way back to the other ways to sign in, which fires `back`. */
  readonly canGoBack: InputSignal<boolean | undefined> = input<boolean | undefined>()
  /** Fires when someone wants the other ways to sign in. */
  readonly back: OutputEmitterRef<void> = output<void>()
  protected abstract readonly titleKey: string
  protected readonly flow: Signal<EmailLinkFlow> = keyedFlow(
    () => [this.email(), this.ui().callbackURL, this.ui().errorCallbackURL],
    () => {
      return this.create(this.ui(), this.email())
    },
  )
  protected readonly state: Signal<ReturnType<EmailLinkFlow['get']>> = flowState(this.flow)

  protected abstract create(ui: AuthUIValue, email: string | null | undefined): EmailLinkFlow

  protected busy(): boolean {
    return this.state().status === 'submitting'
  }

  protected sent(): boolean {
    return this.state().step === 'sent'
  }

  protected submit(): void {
    void this.flow().submit()
  }
}

/** Sign in with a link sent by email. Needs the `magicLink` plugin. */
@Component({
  selector: 'ag-magic-link',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: IMPORTS,
  template: TEMPLATE,
})
export class MagicLink extends EmailLinkScreen {
  protected readonly titleKey = 'titles.magicLink'

  protected create(ui: AuthUIValue, email: string | null | undefined): EmailLinkFlow {
    const { client, callbackURL, errorCallbackURL } = ui
    return magicLinkFlow(client, { callbackURL, errorCallbackURL, email })
  }
}

/** Sends the verification email again, such as after a sign-in said `EMAIL_NOT_VERIFIED`. */
@Component({
  selector: 'ag-verify-email',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: IMPORTS,
  template: TEMPLATE,
})
export class VerifyEmail extends EmailLinkScreen {
  protected readonly titleKey = 'actions.verifyEmail'

  protected create(ui: AuthUIValue, email: string | null | undefined): EmailLinkFlow {
    return verifyEmailFlow(ui.client, { callbackURL: ui.callbackURL, email })
  }
}
