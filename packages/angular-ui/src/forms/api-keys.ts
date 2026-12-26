import {
  ChangeDetectionStrategy,
  Component,
  type InputSignal,
  input,
  type OutputEmitterRef,
  output,
  type Signal,
  signal,
  type WritableSignal,
} from '@angular/core'
import {
  type ApiKeyItem,
  type ApiKeysFlow,
  apiKeysFlow,
  type CreateApiKeyFlow,
  createApiKeyFlow,
  KEY_LIFETIMES,
} from '@authward/ui-core'
import { Messages } from '../bits'
import { Button } from '../button'
import { Card } from '../card'
import { Screen } from '../context'
import { Field } from '../field'
import { Form } from '../form'
import { CONTENTS } from '../host'
import {
  ConfirmButton,
  CopyButton,
  formatDate,
  ListStatus,
  Select,
  type SelectOption,
} from '../list-parts'
import { flowState, listState } from '../use-flow'

/** Shows a new secret once, with copy, until the user says they saved it. */
@Component({
  selector: 'ag-api-key-secret',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, CopyButton],
  template: `<section [attr.class]="cx('form')" [attr.aria-label]="t('titles.newKey')"><p [attr.class]="cx('label')">{{ t('titles.newKey') }}</p><p [attr.class]="cx('hint')">{{ t('hints.newKey') }}</p><code class="ag-secret">{{ secret() }}</code><span class="ag-row"><ag-copy-button [text]="secret()" /><button agButton type="button" (click)="done.emit()">{{ t('actions.keySaved') }}</button></span></section>`,
})
export class ApiKeySecret extends Screen {
  readonly secret: InputSignal<string> = input.required<string>()
  /** Fires when the user says they saved the secret. */
  readonly done: OutputEmitterRef<void> = output<void>()
}

/** Names a new API key and picks how long it works. */
@Component({
  selector: 'ag-create-api-key',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [ApiKeySecret, Button, Field, Form, Messages, Select],
  template: `@if (state().step === 'created' && state().data; as data) {<ag-api-key-secret [secret]="data.key" (done)="flow().dismiss()" />} @else {<form agForm (sent)="submit()"><ag-messages [error]="state().error" [notice]="null" /><ag-field [label]="t('labels.keyName')" name="api-key-name" autocomplete="off" [maxlength]="64" [value]="state().values.name" [error]="state().fieldErrors.name" (valueChange)="flow().setField('name', $event)" /><ag-select [label]="t('labels.expiresIn')" [value]="state().values.expiresInDays" [options]="lifetimes()" (valueChange)="flow().setField('expiresInDays', $event)" /><button agButton [busy]="state().status === 'submitting'">{{ t('actions.createKey') }}</button></form>}`,
})
export class CreateApiKey extends Screen {
  readonly flow: InputSignal<CreateApiKeyFlow> = input.required<CreateApiKeyFlow>()
  /** Fires once a key is made. */
  readonly created: OutputEmitterRef<void> = output<void>()
  protected readonly state: Signal<ReturnType<CreateApiKeyFlow['get']>> = flowState(this.flow)

  protected lifetimes(): readonly SelectOption[] {
    return KEY_LIFETIMES.map((days) => ({
      value: String(days),
      label: days === 0 ? this.t('labels.never') : this.t('labels.days', { count: days }),
    }))
  }

  protected async submit(): Promise<void> {
    if (await this.flow().submit()) this.created.emit()
  }
}

/**
 * Lists the user's API keys by name and first characters, and creates, turns off, rotates
 * and deletes them. A full secret appears once, right after it is made, and is never kept.
 */
@Component({
  selector: 'ag-api-keys',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [ApiKeySecret, Button, Card, ConfirmButton, CreateApiKey, ListStatus],
  template: `<ag-card [title]="t('titles.apiKeys')" step="api-keys"><div [attr.class]="cx('form')"><ag-list-status [state]="state()" />@if (rotated(); as secret) {<ag-api-key-secret [secret]="secret" (done)="rotated.set(null)" />}@if (state().status === 'ready' && state().items.length === 0) {<p [attr.class]="cx('hint')">{{ t('labels.noKeys') }}</p>}<ul class="ag-list">@for (item of state().items; track item.id) {<li class="ag-item"><span class="ag-item-text"><span [attr.class]="cx('label')">{{ item.name }}</span>@if (detail(item); as text) {<span [attr.class]="cx('hint')">{{ text }}</span>}</span><span class="ag-row"><button agButton type="button" [variant]="'secondary'" [busy]="state().pending === item.id" [disabled]="locked()" (click)="toggle(item)">{{ t(item.enabled ? 'actions.turnOff' : 'actions.turnOn') }}</button><ag-confirm-button [label]="t('actions.rotate')" [disabled]="locked()" (confirmed)="rotate(item.id)" /><ag-confirm-button [label]="t('actions.delete')" [disabled]="locked()" (confirmed)="remove(item.id)" /></span></li>}</ul><ag-create-api-key [flow]="create" (created)="reload()" /></div></ag-card>`,
})
export class ApiKeys extends Screen {
  protected readonly flow: ApiKeysFlow = apiKeysFlow(this.ui().client)
  protected readonly create: CreateApiKeyFlow = createApiKeyFlow(this.ui().client)
  protected readonly state: Signal<ReturnType<ApiKeysFlow['get']>> = listState(this.flow)
  /** A rotated key's new secret, shown once. */
  protected readonly rotated: WritableSignal<string | null> = signal(null)

  protected locked(): boolean {
    return this.state().pending !== null
  }

  protected detail(item: ApiKeyItem): string {
    const locale = this.ui().locale.code
    const date = (value: Date | null): string => formatDate(locale, value)
    return [
      `${item.start}…`,
      item.enabled ? '' : this.t('labels.keyOff'),
      item.expiresAt
        ? this.t('labels.expires', { date: date(item.expiresAt) })
        : this.t('labels.never'),
      item.lastUsedAt
        ? this.t('labels.lastUsed', { date: date(item.lastUsedAt) })
        : this.t('labels.neverUsed'),
    ]
      .filter(Boolean)
      .join(' · ')
  }

  protected toggle(item: ApiKeyItem): void {
    void this.flow.setEnabled(item.id, !item.enabled)
  }

  protected async rotate(id: string): Promise<void> {
    this.rotated.set(await this.flow.rotate(id))
  }

  protected remove(id: string): void {
    void this.flow.remove(id)
  }

  protected reload(): void {
    void this.flow.load()
  }
}
