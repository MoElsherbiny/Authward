import { ChangeDetectionStrategy, Component, type InputSignal, input } from '@angular/core'
import { Screen } from './context'

/** A button that shows progress and can't be pressed twice while busy. Use it on `<button>`. */
@Component({
  selector: 'button[agButton]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[attr.class]': "cx('button')",
    '[attr.type]': "type() ?? 'submit'",
    '[attr.data-variant]': "variant() ?? 'primary'",
    '[attr.disabled]': "busy() || disabled() ? '' : null",
    '[attr.aria-busy]': "busy() ? 'true' : null",
  },
  template: `@if (busy()) {<span class="ag-spinner" aria-hidden="true"></span>}<ng-content />`,
})
export class Button extends Screen {
  readonly busy: InputSignal<boolean | undefined> = input<boolean | undefined>()
  readonly disabled: InputSignal<boolean | undefined> = input<boolean | undefined>()
  readonly variant: InputSignal<'primary' | 'secondary' | 'danger' | undefined> = input<
    'primary' | 'secondary' | 'danger' | undefined
  >()
  readonly type: InputSignal<'submit' | 'button' | undefined> = input<
    'submit' | 'button' | undefined
  >()
}
