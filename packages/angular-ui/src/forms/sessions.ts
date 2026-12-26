import {
  ChangeDetectionStrategy,
  Component,
  type InputSignal,
  input,
  type Signal,
} from '@angular/core'
import {
  type LinkedAccountsFlow,
  linkedAccountsFlow,
  type ProviderOption,
  type SessionItem,
  type SessionsFlow,
  sessionsFlow,
} from '@authward/ui-core'
import { Button } from '../button'
import { Card } from '../card'
import { Screen } from '../context'
import { CONTENTS } from '../host'
import { ConfirmButton, formatDate, ListStatus } from '../list-parts'
import { keyedFlow, listState } from '../use-flow'

/**
 * Lists the devices signed in to this account. Other devices can be signed out one by
 * one or all at once, each after a second press. Device names come from a fixed list,
 * never from the raw browser text.
 */
@Component({
  selector: 'ag-sessions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Card, ConfirmButton, ListStatus],
  template: `<ag-card [title]="t('titles.sessions')" step="sessions"><div [attr.class]="cx('form')"><ag-list-status [state]="state()" />@if (state().items.length > 0) {<ul class="ag-list">@for (item of state().items; track item.id) {<li class="ag-item"><span class="ag-item-text"><span [attr.class]="cx('label')">{{ deviceName(item) }}</span><span [attr.class]="cx('hint')">{{ detail(item) }}</span></span><span class="ag-row">@if (item.current) {<span class="ag-badge">{{ t('labels.thisDevice') }}</span>} @else {<ag-confirm-button [label]="t('actions.signOutDevice')" [busy]="state().pending === item.id" [disabled]="state().pending !== null" (confirmed)="revoke(item.id)" />}</span></li>}</ul>}@if (state().status === 'ready' && others() === 0) {<p [attr.class]="cx('hint')">{{ t('labels.noSessions') }}</p>}@if (others() > 0) {<ag-confirm-button [label]="t('actions.signOutOthers')" [busy]="state().pending === '*'" [disabled]="state().pending !== null" (confirmed)="revokeOthers()" />}</div></ag-card>`,
})
export class Sessions extends Screen {
  /** The id of this device's session, so it is marked and can't be signed out from the list. */
  readonly currentSessionId: InputSignal<string | null | undefined> = input<
    string | null | undefined
  >()
  protected readonly flow: Signal<SessionsFlow> = keyedFlow(
    () => [this.currentSessionId()],
    () => {
      return sessionsFlow(this.ui().client, { currentSessionId: this.currentSessionId() })
    },
  )
  protected readonly state: Signal<ReturnType<SessionsFlow['get']>> = listState(this.flow)

  protected others(): number {
    return this.state().items.filter((item) => !item.current).length
  }

  protected deviceName(item: SessionItem): string {
    const { browser, os } = item.device
    if (browser && os) return this.t('labels.deviceOn', { browser, os })
    return browser ?? os ?? this.t('labels.unknownDevice')
  }

  protected detail(item: SessionItem): string {
    if (item.current) return this.t('labels.thisDevice')
    const date = formatDate(this.ui().locale.code, item.lastActiveAt ?? item.createdAt)
    return this.t('labels.lastActive', { date })
  }

  protected revoke(id: string): void {
    void this.flow().revoke(id)
  }

  protected revokeOthers(): void {
    void this.flow().revokeOthers()
  }
}

/**
 * Lists the ways to sign in: password and connected providers. The last one can't be
 * removed, so nobody locks themselves out.
 */
@Component({
  selector: 'ag-linked-accounts',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Card, ConfirmButton, ListStatus],
  template: `<ag-card [title]="t('titles.linkedAccounts')" step="accounts"><div [attr.class]="cx('form')"><ag-list-status [state]="state()" />@if (state().items.length > 0) {<ul class="ag-list">@for (item of state().items; track item.id) {<li class="ag-item"><span class="ag-item-text"><span [attr.class]="cx('label')">{{ label(item.providerId) }}</span></span><span class="ag-row"><ag-confirm-button [label]="t('actions.unlink')" [busy]="state().pending === item.id" [disabled]="state().pending !== null" (confirmed)="unlink(item)" /></span></li>}</ul>}@for (item of unlinked(); track item.id) {<button agButton type="button" [variant]="'secondary'" [busy]="state().pending === item.id" [disabled]="state().pending !== null" (click)="connect(item.id)">{{ t('actions.link', { provider: item.label }) }}</button>}</div></ag-card>`,
})
export class LinkedAccounts extends Screen {
  /** Providers people can connect. Default: the ones the server has on. */
  readonly providers: InputSignal<readonly ProviderOption[] | undefined> = input<
    readonly ProviderOption[] | undefined
  >()
  /** Where the provider sends people back. Default: the provider's `callbackURL`. */
  readonly callbackURL: InputSignal<string | undefined> = input<string | undefined>()
  /** Opens the provider's page. Default: the provider's `navigate`. Only `https` addresses arrive here. */
  readonly navigate: InputSignal<((url: string) => void) | undefined> = input<
    ((url: string) => void) | undefined
  >()
  protected readonly flow: Signal<LinkedAccountsFlow> = keyedFlow(
    () => [this.callbackURL() ?? this.ui().callbackURL],
    () => {
      const callbackURL = this.callbackURL() ?? this.ui().callbackURL
      return linkedAccountsFlow(this.ui().client, { callbackURL })
    },
  )
  protected readonly state: Signal<ReturnType<LinkedAccountsFlow['get']>> = listState(this.flow)

  protected offered(): readonly ProviderOption[] {
    return this.providers() ?? this.ui().features.providers
  }

  protected unlinked(): readonly ProviderOption[] {
    const linked = new Set(this.state().items.map((item) => item.providerId))
    return this.offered().filter((item) => !linked.has(item.id))
  }

  protected label(id: string): string {
    if (id === 'credential') return this.t('labels.passwordMethod')
    return this.offered().find((item) => item.id === id)?.label ?? id
  }

  protected unlink(item: Parameters<LinkedAccountsFlow['unlink']>[0]): void {
    void this.flow().unlink(item)
  }

  protected async connect(id: string): Promise<void> {
    const url = await this.flow().link(id)
    if (url) (this.navigate() ?? this.ui().navigate)(url)
  }
}
