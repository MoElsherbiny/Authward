import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  type InputSignal,
  input,
  type OutputEmitterRef,
  output,
  type Signal,
  signal,
  viewChild,
  type WritableSignal,
} from '@angular/core'
import { initials, type ListState, safeLogo } from '@authward/ui-core'
import { Messages } from './bits'
import { Button } from './button'
import { nextId, Screen } from './context'
import { CONTENTS } from './host'

/**
 * A button for a step that can't be undone. The first press arms it and the label asks
 * for a second press, so one stray tap never signs out a device or removes a passkey.
 */
@Component({
  selector: 'ag-confirm-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button],
  template: `<button agButton type="button" [variant]="armed() ? 'danger' : 'secondary'" [busy]="busy()" [disabled]="disabled()" (click)="press()">{{ armed() ? t('actions.confirmAgain') : label() }}</button>`,
})
export class ConfirmButton extends Screen {
  readonly label: InputSignal<string> = input.required<string>()
  readonly busy: InputSignal<boolean | undefined> = input<boolean | undefined>()
  readonly disabled: InputSignal<boolean | undefined> = input<boolean | undefined>()
  /** Fires on the second press. */
  readonly confirmed: OutputEmitterRef<void> = output<void>()
  protected readonly armed: WritableSignal<boolean> = signal(false)

  protected press(): void {
    if (!this.armed()) {
      this.armed.set(true)
      return
    }
    this.armed.set(false)
    this.confirmed.emit()
  }
}

/** A list's messages and loading line, shared by the list screens. */
@Component({
  selector: 'ag-list-status',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Messages],
  template: `<ag-messages [error]="state().error" [notice]="state().notice" />@if (state().status === 'loading' && state().items.length === 0) {<p [attr.class]="cx('hint')" role="status">{{ t('labels.loading') }}</p>}`,
})
export class ListStatus extends Screen {
  readonly state: InputSignal<ListState<unknown>> = input.required<ListState<unknown>>()
}

/** One choice of a `Select`. */
export interface SelectOption {
  readonly value: string
  readonly label: string
}

/** A labeled native select, so keyboards and screen readers get the platform's own control. */
@Component({
  selector: 'ag-select',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  template: `<div [attr.class]="cx('field')"><label [attr.class]="hideLabel() ? 'ag-sr-only' : cx('label')" [attr.for]="id">{{ label() }}</label><select #select [id]="id" [attr.class]="cx('input')" [attr.disabled]="disabled() ? '' : null" (change)="changed($event)">@for (option of options(); track option.value) {<option [attr.value]="option.value">{{ option.label }}</option>}</select></div>`,
})
export class Select extends Screen {
  readonly label: InputSignal<string> = input.required<string>()
  readonly value: InputSignal<string> = input.required<string>()
  readonly options: InputSignal<readonly SelectOption[]> = input.required<readonly SelectOption[]>()
  readonly disabled: InputSignal<boolean | undefined> = input<boolean | undefined>()
  readonly hideLabel: InputSignal<boolean | undefined> = input<boolean | undefined>()
  /** Fires with the chosen option's value. */
  readonly valueChange: OutputEmitterRef<string> = output<string>()
  protected readonly id: string = nextId()
  private readonly select: Signal<ElementRef<HTMLSelectElement> | undefined> =
    viewChild<ElementRef<HTMLSelectElement>>('select')

  constructor() {
    super()
    // Pick the option through the element, so no `value` attribute lands in the markup.
    afterRenderEffect(() => {
      const index = this.options().findIndex((option) => option.value === this.value())
      const element = this.select()?.nativeElement
      if (element) element.selectedIndex = index
    })
  }

  protected changed(event: Event): void {
    this.valueChange.emit((event.target as HTMLSelectElement).value)
  }
}

/** Copies a secret to the clipboard and says so. The text itself is never logged. */
@Component({
  selector: 'ag-copy-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button],
  template: `<button agButton type="button" [variant]="'secondary'" (click)="copy()">{{ t(copied() ? 'actions.copied' : 'actions.copy') }}</button>`,
})
export class CopyButton extends Screen {
  readonly text: InputSignal<string> = input.required<string>()
  protected readonly copied: WritableSignal<boolean> = signal(false)

  protected copy(): void {
    const write = globalThis.navigator?.clipboard?.writeText(this.text())
    void write?.then(() => this.copied.set(true)).catch(() => this.copied.set(false))
  }
}

/** A round picture, or initials when there is no safe `https` picture. */
@Component({
  selector: 'ag-avatar-picture',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  template: `@if (src(); as src) {<img class="ag-avatar" [attr.src]="src" alt="" referrerpolicy="no-referrer" />} @else {<span class="ag-avatar" aria-hidden="true">{{ letters() }}</span>}`,
})
export class AvatarPicture {
  readonly name: InputSignal<string | null | undefined> = input<string | null | undefined>()
  readonly email: InputSignal<string | null | undefined> = input<string | null | undefined>()
  readonly image: InputSignal<string | null | undefined> = input<string | null | undefined>()

  protected src(): string | undefined {
    return safeLogo(this.image()) ?? undefined
  }

  protected letters(): string {
    return initials(this.name(), this.email())
  }
}

/** Formats a date in the screen's language, or nothing when it's missing. */
export function formatDate(locale: string, date: Date | null): string {
  if (!date || Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

/** A role's display name, falling back to the role itself for custom roles. */
export function roleLabel(t: (key: string) => string, role: string): string {
  const key = `roles.${role}`
  const label = t(key)
  return label === key ? role : label
}
