import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type InputSignal,
  input,
  type OutputEmitterRef,
  output,
  type Signal,
} from '@angular/core'
import { Button } from './button'
import { Screen } from './context'
import { CONTENTS } from './host'

/** A button that reads like a link, for a step back or another way. */
@Component({
  selector: 'ag-link-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  template: `<button type="button" [attr.class]="cx('link')" (click)="pressed.emit()">{{ label() }}</button>`,
})
export class LinkButton extends Screen {
  readonly label: InputSignal<string> = input.required<string>()
  readonly pressed: OutputEmitterRef<void> = output<void>()
}

/** "Send again", which waits with a countdown between sends. */
@Component({
  selector: 'ag-resend-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button],
  template: `<button agButton type="button" [variant]="'secondary'" [disabled]="resendIn() > 0 || busy()" (click)="pressed.emit()">{{ text() }}</button>`,
})
export class ResendButton extends Screen {
  /** Seconds to wait, from the flow's state. */
  readonly resendIn: InputSignal<number> = input.required<number>()
  readonly busy: InputSignal<boolean | undefined> = input<boolean | undefined>()
  /** The wording when it can be pressed. Default "Send again". */
  readonly label: InputSignal<string | undefined> = input<string | undefined>()
  readonly pressed: OutputEmitterRef<void> = output<void>()
  protected readonly text: Signal<string> = computed(() =>
    this.resendIn() > 0
      ? this.t('actions.resendIn', { seconds: this.resendIn() })
      : (this.label() ?? this.t('actions.resend')),
  )
}
