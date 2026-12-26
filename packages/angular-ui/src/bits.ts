import { ChangeDetectionStrategy, Component, type InputSignal, input } from '@angular/core'
import {
  errorText,
  type FlowError,
  type MessageKey,
  retryText,
  safeLinkHref,
} from '@authward/ui-core'
import { Screen } from './context'
import { CONTENTS } from './host'

type Values = Readonly<Record<string, string | number>>

/** Shows the flow's error (announced at once) or notice (announced politely). */
@Component({
  selector: 'ag-messages',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  template: `<div role="alert">@if (error(); as error) {<p [attr.class]="cx('alert')" data-tone="error">{{ text(error) }}</p>}</div>@if (wait(); as wait) {<p [attr.class]="cx('hint')" aria-hidden="true">{{ wait }}</p>}<div role="status">@if (notice(); as notice) {<p [attr.class]="cx('alert')" data-tone="success">{{ t(notice, values()) }}</p>}</div>`,
})
export class Messages extends Screen {
  readonly error: InputSignal<FlowError | null> = input.required<FlowError | null>()
  readonly notice: InputSignal<MessageKey | null> = input.required<MessageKey | null>()
  readonly values: InputSignal<Values | undefined> = input<Values | undefined>()

  protected text(error: FlowError): string {
    return errorText(this.ui().t, error, this.values())
  }

  /** Outside the alert, so a screen reader isn't told about every second. */
  protected wait(): string | null {
    return retryText(this.ui().t, this.error())
  }
}

/** A password strength bar with a text label for screen readers and everyone else. */
@Component({
  selector: 'ag-strength-meter',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  template: `<div [attr.class]="cx('field')"><div class="ag-meter" aria-hidden="true"><span [style.inline-size.%]="(score() / 4) * 100"></span></div><p [attr.class]="cx('hint')" aria-live="polite">{{ t('labels.passwordStrength') }}: {{ t(label()) }}</p></div>`,
})
export class StrengthMeter extends Screen {
  readonly score: InputSignal<number> = input.required<number>()
  readonly label: InputSignal<string> = input.required<string>()
}

/** A link to another screen, shown only when the app gave a safe address (no `javascript:`). */
@Component({
  selector: 'ag-nav-link',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  template: `@if (safe(); as href) {<a [attr.class]="cx('link')" [attr.href]="href">{{ label() }}</a>}`,
})
export class NavLink extends Screen {
  readonly href: InputSignal<string | undefined> = input.required<string | undefined>()
  readonly label: InputSignal<string> = input.required<string>()

  protected safe(): string | undefined {
    return safeLinkHref(this.href())
  }
}
