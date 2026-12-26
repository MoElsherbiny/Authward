import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type InputSignal,
  input,
  type Signal,
  signal,
  type WritableSignal,
} from '@angular/core'
import {
  type PasskeyItem,
  type PasskeysFlow,
  passkeysFlow,
  type RegisterPasskey,
} from '@authward/ui-core'
import { Button } from '../button'
import { Card } from '../card'
import { Screen } from '../context'
import { Field } from '../field'
import { Form } from '../form'
import { CONTENTS } from '../host'
import { ConfirmButton, ListStatus } from '../list-parts'
import { keyedFlow, listState } from '../use-flow'

const ROW = `@if (drafts().get(item.id); as draft) {<li class="ag-item"><form agForm (sent)="save(item.id)"><ag-field [label]="t('labels.passkeyName')" [value]="draft.text" [maxlength]="100" (valueChange)="edit(item.id, $event)" /><span class="ag-row"><button agButton [busy]="state().pending === item.id">{{ t('actions.save') }}</button><button agButton type="button" [variant]="'secondary'" (click)="stop(item.id)">{{ t('actions.cancel') }}</button></span></form></li>} @else {<li class="ag-item"><span class="ag-item-text"><span [attr.class]="cx('label')">{{ item.name ?? t('titles.passkeys') }}</span><span [attr.class]="cx('hint')">{{ t(item.backedUp ? 'labels.synced' : 'labels.thisKeyOnly') }}</span></span><span class="ag-row"><button agButton type="button" [variant]="'secondary'" [disabled]="locked()" (click)="edit(item.id, item.name ?? '')">{{ t('actions.rename') }}</button><ag-confirm-button [label]="t('actions.remove')" [busy]="state().pending === item.id" [disabled]="locked()" (confirmed)="remove(item)" /></span></li>}`

/**
 * Lists the user's passkeys and adds, renames and removes them. Removing asks for a second
 * press. Adding runs the browser's own passkey prompt through `register`.
 */
@Component({
  selector: 'ag-passkeys',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Card, ConfirmButton, Field, Form, ListStatus],
  template: `<ag-card [title]="t('titles.passkeys')" [subtitle]="t('hints.passkeys')" step="passkeys"><div [attr.class]="cx('form')"><ag-list-status [state]="state()" />@if (state().items.length > 0) {<ul class="ag-list">@for (item of state().items; track item.id) {${ROW}}</ul>}@if (state().status === 'ready' && state().items.length === 0) {<p [attr.class]="cx('hint')">{{ t('labels.noPasskeys') }}</p>}@if (prompt()) {<form agForm (sent)="add()"><ag-field [label]="t('labels.passkeyName')" name="passkey-name" [maxlength]="100" [value]="name()" (valueChange)="name.set($event)" /><button agButton [busy]="state().pending === '+'" [disabled]="locked()">{{ t('actions.addPasskey') }}</button></form>}</div></ag-card>`,
})
export class Passkeys extends Screen {
  /**
   * Runs the browser's passkey prompt, such as
   * `(options) => addPasskey(client, options)` from `@authward/passkey/client`.
   * Default: the provider's `passkey.register`. Without either, adding is turned off.
   */
  readonly register: InputSignal<RegisterPasskey | undefined> = input<RegisterPasskey | undefined>()
  protected readonly prompt: Signal<RegisterPasskey | undefined> = computed(
    () => this.register() ?? this.ui().passkey.register,
  )
  protected readonly flow: Signal<PasskeysFlow> = keyedFlow(
    () => [this.prompt() !== undefined],
    () => {
      return passkeysFlow(this.ui().client, { register: this.prompt() })
    },
  )
  protected readonly state: Signal<ReturnType<PasskeysFlow['get']>> = listState(this.flow)
  protected readonly name: WritableSignal<string> = signal('')
  /** The rows being renamed, with the name typed so far. */
  protected readonly drafts: WritableSignal<ReadonlyMap<string, { readonly text: string }>> =
    signal(new Map())

  protected locked(): boolean {
    return this.state().pending !== null
  }

  protected edit(id: string, text: string): void {
    this.drafts.update((drafts) => new Map(drafts).set(id, { text }))
  }

  protected stop(id: string): void {
    this.drafts.update((drafts) => {
      const next = new Map(drafts)
      next.delete(id)
      return next
    })
  }

  protected async save(id: string): Promise<void> {
    if (await this.flow().rename(id, this.drafts().get(id)?.text ?? '')) this.stop(id)
  }

  protected remove(item: PasskeyItem): void {
    void this.flow().remove(item.id)
  }

  protected async add(): Promise<void> {
    if (await this.flow().add(this.name())) this.name.set('')
  }
}
