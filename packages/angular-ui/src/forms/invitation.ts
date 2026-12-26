import {
  ChangeDetectionStrategy,
  Component,
  type InputSignal,
  input,
  type OutputEmitterRef,
  output,
  type Signal,
} from '@angular/core'
import { type AcceptInvitationFlow, acceptInvitationFlow } from '@authward/ui-core'
import { Messages, NavLink } from '../bits'
import { Button } from '../button'
import { Card } from '../card'
import { Screen } from '../context'
import { CONTENTS } from '../host'
import { roleLabel } from '../list-parts'
import { LoadingCard, RetryCard, SignInFirst } from '../request-parts'
import { flowState, keyedFlow, loadOnce } from '../use-flow'

type Values = Readonly<Record<string, string | number>>

const READY = `<ag-card [title]="t('titles.invitation')" [subtitle]="t(data.inviterEmail ? 'hints.invitation' : 'hints.invitationNoInviter', values())" step="ready"><div [attr.class]="cx('form')"><ag-messages [error]="state().error" [notice]="null" />@if (state().error?.code === 'EMAIL_NOT_VERIFIED') {<ag-nav-link [href]="ui().links.verifyEmail" [label]="t('actions.resendVerification')" />}<span class="ag-row"><button agButton type="button" [busy]="busy()" (click)="accept()">{{ t('actions.accept') }}</button><button agButton type="button" [variant]="'secondary'" [disabled]="busy()" (click)="reject()">{{ t('actions.decline') }}</button></span></div></ag-card>`

/**
 * Shows who invited the user and to which organization, then accepts or declines. The
 * server only accepts an invitation that is pending and was sent to the signed-in email.
 * Someone who isn't signed in gets links to sign in or up first.
 */
@Component({
  selector: 'ag-accept-invitation',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Card, LoadingCard, Messages, NavLink, RetryCard, SignInFirst],
  template: `@if (state().step === 'sign-in') {<ag-sign-in-first [title]="t('titles.invitation')" [hint]="t('hints.invitationSignIn')" />} @else if (state().step === 'invalid') {<ag-card [title]="t('titles.invitationInvalid')" [subtitle]="t('hints.invitationInvalid')" step="invalid"><ag-nav-link [href]="ui().links.reauthenticate" [label]="t('actions.otherAccount')" /></ag-card>} @else if (state().step === 'error') {<ag-retry-card [error]="state().error" (retry)="flow().load()" />} @else if (state().step === 'loading' || !state().data) {<ag-loading-card [title]="t('titles.invitation')" />} @else if (state().data; as data) {@switch (state().step) {
    @case ('accepted') {<ag-card [title]="t('titles.invitationAccepted', { organization: data.organizationName })" step="accepted"><ag-nav-link [href]="continueURL()" [label]="t('actions.continue')" /></ag-card>}
    @case ('rejected') {<ag-card [title]="t('titles.invitationDeclined')" step="rejected" />}
    @default {${READY}}
  }}`,
})
export class AcceptInvitation extends Screen {
  /** The id from the invitation link. A malformed id shows "doesn't work" with no request. */
  readonly invitationId: InputSignal<string | null | undefined> = input.required<
    string | null | undefined
  >()
  /** Where "Continue" goes after joining. Only same-site paths and https links are kept. */
  readonly continueURL: InputSignal<string | undefined> = input<string | undefined>()
  /** Fires after the invitation is accepted. */
  readonly accepted: OutputEmitterRef<void> = output<void>()
  protected readonly flow: Signal<AcceptInvitationFlow> = keyedFlow(
    () => [this.invitationId()],
    () => {
      return acceptInvitationFlow(this.ui().client, { invitationId: this.invitationId() })
    },
  )
  protected readonly state: Signal<ReturnType<AcceptInvitationFlow['get']>> = flowState(this.flow)

  constructor() {
    super()
    loadOnce(this.flow)
  }

  protected busy(): boolean {
    return this.state().status === 'submitting'
  }

  protected values(): Values {
    const data = this.state().data
    return {
      organization: data?.organizationName ?? '',
      role: roleLabel((key) => this.t(key), data?.role ?? ''),
      inviter: data?.inviterEmail ?? '',
    }
  }

  protected async accept(): Promise<void> {
    if (await this.flow().accept()) this.accepted.emit()
  }

  protected reject(): void {
    void this.flow().reject()
  }
}
