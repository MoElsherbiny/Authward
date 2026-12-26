import {
  ChangeDetectionStrategy,
  Component,
  type InputSignal,
  input,
  type OutputEmitterRef,
  output,
  type Signal,
} from '@angular/core'
import {
  type CreateOrganizationFlow,
  createOrganizationFlow,
  type OrganizationsFlow,
  organizationsFlow,
} from '@authward/ui-core'
import { Messages } from '../bits'
import { Button } from '../button'
import { Card } from '../card'
import { Screen } from '../context'
import { Field } from '../field'
import { Form } from '../form'
import { CONTENTS } from '../host'
import { AvatarPicture, ListStatus } from '../list-parts'
import { flowState, keyedFlow, listState } from '../use-flow'

const BADGE = `<span [attr.class]="cx('hint')"><span class="ag-badge">{{ t('labels.current') }}</span></span>`

const PERSONAL = `<li class="ag-item"><span class="ag-item-text"><span [attr.class]="cx('label')">{{ t('labels.personalAccount') }}</span>@if (personalActive()) {${BADGE}}</span><span class="ag-row"><button agButton type="button" [variant]="'secondary'" [busy]="state().pending === '-'" [disabled]="locked() || personalActive()" (click)="open(null)">{{ t('actions.open') }}</button></span></li>`

const ROW = `<li class="ag-item"><span class="ag-item-text"><span [attr.class]="cx('label')"><span class="ag-row"><ag-avatar-picture [name]="item.name" [image]="item.logo" />{{ item.name }}</span></span>@if (item.active) {${BADGE}} @else if (item.slug) {<span [attr.class]="cx('hint')">{{ item.slug }}</span>}</span><span class="ag-row"><button agButton type="button" [variant]="'secondary'" [busy]="state().pending === item.id" [disabled]="locked() || item.active" (click)="open(item.id)">{{ t('actions.open') }}</button></span></li>`

/** Lists the user's organizations and opens one. The server checks membership on every switch. */
@Component({
  selector: 'ag-organization-switcher',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [AvatarPicture, Button, Card, ListStatus],
  template: `<ag-card [title]="t('titles.organizations')" step="organizations"><div [attr.class]="cx('form')"><ag-list-status [state]="state()" /><ul class="ag-list">@if (allowPersonal() !== false) {${PERSONAL}}@for (item of state().items; track item.id) {${ROW}}</ul></div></ag-card>`,
})
export class OrganizationSwitcher extends Screen {
  /** The session's open organization, or `null` for the personal account. */
  readonly activeOrganizationId: InputSignal<string | null | undefined> = input<
    string | null | undefined
  >()
  /** Show "Personal account" as a choice. On by default. */
  readonly allowPersonal: InputSignal<boolean | undefined> = input<boolean | undefined>()
  /** Fires after a switch, such as to refresh the page's data. */
  readonly switched: OutputEmitterRef<string | null> = output<string | null>()
  protected readonly flow: Signal<OrganizationsFlow> = keyedFlow(
    () => [this.activeOrganizationId()],
    () => {
      const activeOrganizationId = this.activeOrganizationId()
      return organizationsFlow(this.ui().client, { activeOrganizationId })
    },
  )
  protected readonly state: Signal<ReturnType<OrganizationsFlow['get']>> = listState(this.flow)

  protected locked(): boolean {
    return this.state().pending !== null
  }

  protected personalActive(): boolean {
    return this.flow().activeId() === null
  }

  protected async open(id: string | null): Promise<void> {
    if (await this.flow().setActive(id)) this.switched.emit(id)
  }
}

/** Creates an organization. The address fills itself from the name until edited. */
@Component({
  selector: 'ag-create-organization',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Card, Field, Form, Messages],
  template: `@if (state().step === 'done') {<ag-card [title]="t('titles.createOrganization')" step="done"><div [attr.class]="cx('form')"><ag-messages [error]="null" [notice]="state().notice" /><button agButton type="button" [variant]="'secondary'" (click)="flow().reset()">{{ t('actions.createOrganization') }}</button></div></ag-card>} @else {<ag-card [title]="t('titles.createOrganization')" step="form"><form agForm (sent)="submit()"><ag-messages [error]="state().error" [notice]="null" /><ag-field [label]="t('labels.organizationName')" name="organization-name" autocomplete="organization" [maxlength]="255" [value]="state().values.name" [error]="state().fieldErrors.name" (valueChange)="flow().setField('name', $event)" /><ag-field [label]="t('labels.slug')" name="organization-slug" [maxlength]="48" [hint]="t('hints.slug')" [value]="state().values.slug" [error]="state().fieldErrors.slug" (valueChange)="flow().setField('slug', $event)" /><button agButton [busy]="state().status === 'submitting'">{{ t('actions.createOrganization') }}</button></form></ag-card>}`,
})
export class CreateOrganization extends Screen {
  /** Keep the open organization instead of opening the new one. */
  readonly keepCurrentActive: InputSignal<boolean | undefined> = input<boolean | undefined>()
  /** Fires once the organization exists. */
  readonly created: OutputEmitterRef<{ id: string; slug: string }> = output<{
    id: string
    slug: string
  }>()
  protected readonly flow: Signal<CreateOrganizationFlow> = keyedFlow(
    () => [this.keepCurrentActive()],
    () => {
      const keepCurrentActive = this.keepCurrentActive()
      return createOrganizationFlow(this.ui().client, { keepCurrentActive })
    },
  )
  protected readonly state: Signal<ReturnType<CreateOrganizationFlow['get']>> = flowState(this.flow)

  protected async submit(): Promise<void> {
    const done = await this.flow().submit()
    const data = this.flow().get().data
    if (done && data) this.created.emit(data)
  }
}
