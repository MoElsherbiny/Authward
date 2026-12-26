import {
  ChangeDetectionStrategy,
  Component,
  type InputSignal,
  input,
  type Signal,
} from '@angular/core'
import {
  type ConsentFlow,
  consentFlow,
  type LogoutFlow,
  logoutFlow,
  scopeText,
} from '@authward/ui-core'
import { Messages, NavLink } from '../bits'
import { Button } from '../button'
import { Card } from '../card'
import { Screen } from '../context'
import { CONTENTS } from '../host'
import { Details, LoadingCard, RetryCard, SignInFirst } from '../request-parts'
import { flowState, keyedFlow, loadOnce } from '../use-flow'

/**
 * The consent page of the OpenID provider: which app asks, for what, and where the answer
 * goes. It warns about apps nobody checked and about programs on the user's own device.
 */
@Component({
  selector: 'ag-consent',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Card, Details, LoadingCard, Messages, RetryCard, SignInFirst],
  template: `@switch (state().step) {
    @case ('ready') {@if (state().data; as data) {<ag-card [title]="title()" step="ready"><div [attr.class]="cx('form')"><ag-messages [error]="state().error" [notice]="null" />@if (!data.verified) {<p [attr.class]="cx('hint')">{{ t('hints.consentUnverified') }}</p>}@if (data.onDevice) {<p [attr.class]="cx('hint')">{{ t('hints.consentOnDevice') }}</p>}@if (data.scopes.length > 0) {<p [attr.class]="cx('label')">{{ t('hints.consentScopes') }}</p><ul class="ag-scopes">@for (scope of data.scopes; track scope) {<li>{{ scopeName(scope) }}</li>}</ul>}<ag-details [rows]="[[t('labels.vouchedBy'), data.clientHost], [t('labels.resource'), data.resource], [t('labels.goesTo'), data.redirectOrigin]]" /><button agButton type="button" [busy]="busy()" (click)="answer(true)">{{ t('actions.allow') }}</button><button agButton type="button" [variant]="'secondary'" [disabled]="busy()" (click)="answer(false)">{{ t('actions.deny') }}</button></div></ag-card>}}
    @case ('loading') {<ag-loading-card [title]="title()" />}
    @case ('sign-in') {<ag-sign-in-first [title]="title()" />}
    @case ('error') {<ag-retry-card [error]="state().error" (retry)="flow().load()" />}
    @case ('done') {<ag-card [title]="t('titles.redirecting')" step="done" />}
    @default {<ag-card [title]="t('titles.requestInvalid')" [subtitle]="t('hints.requestInvalid')" step="invalid" />}
  }`,
})
export class Consent extends Screen {
  /** The value of `?consent_request=` on your consent page. */
  readonly consentRequest: InputSignal<string | null | undefined> = input.required<
    string | null | undefined
  >()
  protected readonly flow: Signal<ConsentFlow> = keyedFlow(
    () => [this.consentRequest()],
    () => {
      return consentFlow(this.ui().client, { consentRequest: this.consentRequest() })
    },
  )
  protected readonly state: Signal<ReturnType<ConsentFlow['get']>> = flowState(this.flow)

  constructor() {
    super()
    loadOnce(this.flow)
  }

  protected busy(): boolean {
    return this.state().status === 'submitting'
  }

  protected title(): string {
    const app = this.state().data?.clientName
    return app ? this.t('titles.consent', { app }) : this.t('labels.loading')
  }

  protected scopeName(scope: string): string {
    return scopeText(this.ui().t, scope)
  }

  protected async answer(accept: boolean): Promise<void> {
    const flow = this.flow()
    const url = await (accept ? flow.accept() : flow.deny())
    if (url) this.ui().navigate(url)
  }
}

/** Asks before it signs someone out for another app, since any site can link here. */
@Component({
  selector: 'ag-logout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Card, LoadingCard, Messages, NavLink, RetryCard, SignInFirst],
  template: `@switch (state().step) {
    @case ('ready') {<ag-card [title]="title()" [subtitle]="t('hints.logout')" step="ready"><div [attr.class]="cx('form')"><ag-messages [error]="state().error" [notice]="null" /><button agButton type="button" [busy]="state().status === 'submitting'" (click)="confirm()">{{ t('actions.signOut') }}</button><ag-nav-link [href]="homeURL()" [label]="t('actions.stay')" /></div></ag-card>}
    @case ('loading') {<ag-loading-card [title]="title()" />}
    @case ('sign-in') {<ag-sign-in-first [title]="title()" />}
    @case ('error') {<ag-retry-card [error]="state().error" (retry)="flow().load()" />}
    @case ('done') {<ag-card [title]="t('titles.signedOut')" step="done" />}
    @default {<ag-card [title]="t('titles.requestInvalid')" [subtitle]="t('hints.requestInvalid')" step="invalid" />}
  }`,
})
export class Logout extends Screen {
  /** The value of `?logout_request=` on your sign-out page. */
  readonly logoutRequest: InputSignal<string | null | undefined> = input.required<
    string | null | undefined
  >()
  /** Where "Stay signed in" goes. */
  readonly homeURL: InputSignal<string | undefined> = input<string | undefined>()
  protected readonly flow: Signal<LogoutFlow> = keyedFlow(
    () => [this.logoutRequest()],
    () => {
      return logoutFlow(this.ui().client, { logoutRequest: this.logoutRequest() })
    },
  )
  protected readonly state: Signal<ReturnType<LogoutFlow['get']>> = flowState(this.flow)

  constructor() {
    super()
    loadOnce(this.flow)
  }

  protected title(): string {
    const app = this.state().data?.clientName
    return app ? this.t('titles.logoutFrom', { app }) : this.t('titles.logout')
  }

  protected async confirm(): Promise<void> {
    const url = await this.flow().confirm()
    if (url) this.ui().navigate(url)
  }
}
