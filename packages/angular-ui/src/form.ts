import { ChangeDetectionStrategy, Component, type OutputEmitterRef, output } from '@angular/core'
import { Screen } from './context'

/** A form that never reloads the page and never lets the browser's own popups take over. */
@Component({
  selector: 'form[agForm]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.class]': "cx('form')", novalidate: '', '(submit)': 'send($event)' },
  template: '<ng-content />',
})
export class Form extends Screen {
  /** Fires when the form is sent, instead of the browser's own submit. */
  readonly sent: OutputEmitterRef<void> = output<void>()

  protected send(event: Event): void {
    event.preventDefault()
    this.sent.emit()
  }
}
