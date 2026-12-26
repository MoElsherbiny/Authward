import {
  afterNextRender,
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
import { type MessageKey, passwordIcons } from '@authward/ui-core'
import { nextId, Screen } from './context'
import { CONTENTS } from './host'

/**
 * A labeled input. Errors are tied to it with `aria-describedby` and `aria-invalid`. A
 * `password` field gets a show and hide button.
 */
@Component({
  selector: 'ag-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  template: `<div [attr.class]="cx('field')"><label [attr.class]="cx('label')" [attr.for]="id">{{ label() }}</label><div class="ag-input-row"><input #input [id]="id" [attr.class]="code() ? cx('input') + ' ag-code' : cx('input')" [attr.name]="name() ?? null" [attr.type]="inputType()" [value]="value()" [attr.value]="value()" [attr.autocomplete]="autocomplete() ?? null" [attr.inputmode]="inputmode() ?? null" [attr.maxlength]="maxlength() ?? null" spellcheck="false" autocapitalize="none" [attr.aria-invalid]="error() ? 'true' : null" [attr.aria-describedby]="describedBy() || null" (input)="changed($event)" />@if (type() === 'password') {<button type="button" class="ag-input-action" [attr.aria-pressed]="shown() ? 'true' : 'false'" [attr.title]="toggleLabel()" (click)="shown.set(!shown())"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">@for (d of icons(); track d) {<path [attr.d]="d"></path>}</svg><span class="ag-sr-only">{{ toggleLabel() }}</span></button>}</div>@if (hint()) {<p [attr.class]="cx('hint')" [id]="id + '-hint'">{{ hint() }}</p>}@if (error(); as error) {<p [attr.class]="cx('error')" [id]="id + '-error'">{{ t(error, errorValues()) }}</p>}</div>`,
})
export class Field extends Screen {
  readonly label: InputSignal<string> = input.required<string>()
  readonly value: InputSignal<string> = input.required<string>()
  readonly error: InputSignal<MessageKey | undefined> = input<MessageKey | undefined>()
  readonly errorValues: InputSignal<Readonly<Record<string, string | number>> | undefined> = input<
    Readonly<Record<string, string | number>> | undefined
  >()
  readonly hint: InputSignal<string | undefined> = input<string | undefined>()
  readonly type: InputSignal<'text' | 'email' | 'password' | 'tel' | undefined> = input<
    'text' | 'email' | 'password' | 'tel' | undefined
  >()
  readonly autocomplete: InputSignal<string | undefined> = input<string | undefined>()
  readonly inputmode: InputSignal<'text' | 'email' | 'numeric' | 'tel' | undefined> = input<
    'text' | 'email' | 'numeric' | 'tel' | undefined
  >()
  readonly name: InputSignal<string | undefined> = input<string | undefined>()
  readonly autofocus: InputSignal<boolean | undefined> = input<boolean | undefined>()
  readonly code: InputSignal<boolean | undefined> = input<boolean | undefined>()
  readonly maxlength: InputSignal<number | undefined> = input<number | undefined>()
  /** Fires with the new text as the user types. */
  readonly valueChange: OutputEmitterRef<string> = output<string>()

  protected readonly id: string = nextId()
  protected readonly shown: WritableSignal<boolean> = signal(false)
  private readonly input: Signal<ElementRef<HTMLInputElement> | undefined> =
    viewChild<ElementRef<HTMLInputElement>>('input')

  constructor() {
    super()
    afterNextRender(() => {
      if (this.autofocus()) this.input()?.nativeElement.focus()
    })
  }

  protected inputType(): string {
    const type = this.type() ?? 'text'
    return type === 'password' && this.shown() ? 'text' : type
  }

  protected toggleLabel(): string {
    return this.t(this.shown() ? 'actions.hidePassword' : 'actions.showPassword')
  }

  protected icons(): readonly string[] {
    return this.shown() ? passwordIcons.hide : passwordIcons.show
  }

  protected describedBy(): string {
    const parts = [this.error() ? `${this.id}-error` : '', this.hint() ? `${this.id}-hint` : '']
    return parts.filter(Boolean).join(' ')
  }

  protected changed(event: Event): void {
    this.valueChange.emit((event.target as HTMLInputElement).value)
  }
}
