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
import { type MemberItem, rolesFor } from '@authward/ui-core'
import { Button } from './button'
import { Screen } from './context'
import { CONTENTS } from './host'
import { roleLabel, Select, type SelectOption } from './list-parts'

/** A role picker that changes nothing until "Save", so browsing with the keyboard is safe. */
@Component({
  selector: 'ag-role-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Select],
  template: `<ag-select [label]="t('labels.roleOf', { name: item().name })" [hideLabel]="true" [value]="role()" [options]="options()" [disabled]="locked()" (valueChange)="picked.set($event)" />@if (role() !== item().role) {<button agButton type="button" [busy]="busy()" [disabled]="locked()" (click)="store()">{{ t('actions.save') }}</button>}`,
})
export class RolePicker extends Screen {
  readonly item: InputSignal<MemberItem> = input.required<MemberItem>()
  readonly roles: InputSignal<readonly string[]> = input.required<readonly string[]>()
  readonly locked: InputSignal<boolean> = input.required<boolean>()
  readonly busy: InputSignal<boolean> = input.required<boolean>()
  readonly save: InputSignal<(id: string, role: string) => Promise<boolean>> =
    input.required<(id: string, role: string) => Promise<boolean>>()
  protected readonly picked: WritableSignal<string | null> = signal(null)
  protected readonly role: Signal<string> = computed(() => this.picked() ?? this.item().role)
  protected readonly options: Signal<readonly SelectOption[]> = computed(() =>
    rolesFor(this.roles(), this.item().role).map((value) => ({
      value,
      label: roleLabel(this.ui().t, value),
    })),
  )

  protected async store(): Promise<void> {
    await this.save()(this.item().id, this.role())
    this.picked.set(null)
  }
}
