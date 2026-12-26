import {
  ChangeDetectionStrategy,
  Component,
  type InputSignal,
  input,
  type Signal,
} from '@angular/core'
import {
  type DeviceApprovalFlow,
  type DeviceRequestData,
  deviceApprovalFlow,
} from '@authward/ui-core'
import { Messages } from '../bits'
import { Button } from '../button'
import { Card } from '../card'
import { Screen } from '../context'
import { Field } from '../field'
import { Form } from '../form'
import { CONTENTS } from '../host'
import { formatDate } from '../list-parts'
import { Details, SignInFirst } from '../request-parts'
import { flowState, keyedFlow } from '../use-flow'

/**
 * Lets a signed-in person sign in another device, such as a TV or a terminal, with the code
 * it shows. It says which app asked, when and from where before they decide.
 */
@Component({
  selector: 'ag-device-approval',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Card, Details, Field, Form, Messages, SignInFirst],
  template: `@switch (state().step) {
    @case ('sign-in') {<ag-sign-in-first [title]="t('titles.device')" />}
    @case ('approved') {<ag-card [title]="t('titles.deviceApproved')" [subtitle]="t('hints.deviceApproved')" step="approved" />}
    @case ('denied') {<ag-card [title]="t('titles.deviceDenied')" [subtitle]="t('hints.deviceDenied')" step="denied" />}
    @case ('review') {@if (state().data; as data) {<ag-card [title]="t('titles.deviceReview')" [subtitle]="t('hints.deviceReview', { app: data.clientName })" step="review"><div [attr.class]="cx('form')"><ag-messages [error]="state().error" [notice]="null" /><ag-details [rows]="rows(data)" /><button agButton type="button" [busy]="busy()" (click)="flow().approve()">{{ t('actions.approveDevice') }}</button><button agButton type="button" [variant]="'secondary'" [disabled]="busy()" (click)="flow().deny()">{{ t('actions.denyDevice') }}</button></div></ag-card>}}
    @default {<ag-card [title]="t('titles.device')" [subtitle]="t('hints.device')" step="code"><form agForm (sent)="flow().submitCode()"><ag-messages [error]="state().error" [notice]="null" /><ag-field [label]="t('labels.deviceCode')" name="user-code" autocomplete="off" [value]="state().values.userCode" (valueChange)="flow().setField('userCode', $event)" [error]="state().fieldErrors.userCode" [maxlength]="40" [code]="true" /><button agButton [busy]="busy()">{{ t('actions.continue') }}</button></form></ag-card>}
  }`,
})
export class DeviceApproval extends Screen {
  /** The value of `?user_code=`. It fills the field in; the person still confirms it. */
  readonly userCode: InputSignal<string | null | undefined> = input<string | null | undefined>()
  protected readonly flow: Signal<DeviceApprovalFlow> = keyedFlow(
    () => [this.userCode()],
    () => {
      return deviceApprovalFlow(this.ui().client, { userCode: this.userCode() })
    },
  )
  protected readonly state: Signal<ReturnType<DeviceApprovalFlow['get']>> = flowState(this.flow)

  protected busy(): boolean {
    return this.state().status === 'submitting'
  }

  protected rows(data: DeviceRequestData): readonly (readonly [string, string | null])[] {
    return [
      [this.t('labels.deviceCode'), data.userCode],
      [this.t('labels.requestedAt'), formatDate(this.ui().locale.code, data.requestedAt)],
      [this.t('labels.ipAddress'), data.ipAddress],
      [this.t('labels.program'), data.program],
    ]
  }
}
