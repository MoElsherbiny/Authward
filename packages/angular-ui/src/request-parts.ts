import {
  ChangeDetectionStrategy,
  Component,
  type InputSignal,
  input,
  type OutputEmitterRef,
  output,
} from '@angular/core'
import type { FlowError } from '@authward/ui-core'
import { Messages, NavLink } from './bits'
import { Button } from './button'
import { Card } from './card'
import { Screen } from './context'
import { CONTENTS } from './host'

/** Asks someone to sign in or up first, with links that lead back to this page. */
@Component({
  selector: 'ag-sign-in-first',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Card, NavLink],
  template: `<ag-card [title]="title()" [subtitle]="hint()" step="sign-in"><div [attr.class]="cx('form')"><ag-nav-link [href]="ui().links.signIn" [label]="t('actions.signIn')" /><ag-nav-link [href]="ui().links.signUp" [label]="t('actions.noAccount')" /></div></ag-card>`,
})
export class SignInFirst extends Screen {
  readonly title: InputSignal<string> = input.required<string>()
  readonly hint: InputSignal<string | undefined> = input<string | undefined>()
}

/** The loading line of a page that reads something first. */
@Component({
  selector: 'ag-loading-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Card],
  template: `<ag-card [title]="title()" step="loading"><p [attr.class]="cx('hint')" role="status">{{ t('labels.loading') }}</p></ag-card>`,
})
export class LoadingCard extends Screen {
  readonly title: InputSignal<string> = input.required<string>()
}

/** Says why a page couldn't load, with a button to try again. */
@Component({
  selector: 'ag-retry-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [Button, Card, Messages],
  template: `<ag-card [title]="t('titles.requestFailed')" step="error"><div [attr.class]="cx('form')"><ag-messages [error]="error()" [notice]="null" /><button agButton type="button" (click)="retry.emit()">{{ t('actions.tryAgain') }}</button></div></ag-card>`,
})
export class RetryCard extends Screen {
  readonly error: InputSignal<FlowError | null> = input.required<FlowError | null>()
  readonly retry: OutputEmitterRef<void> = output<void>()
}

/** Facts about a request, as pairs of a label and a value. Unknown ones are left out. */
@Component({
  selector: 'ag-details',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  template: `@if (known().length > 0) {<dl class="ag-details">@for (row of known(); track row[0]) {<div><dt>{{ row[0] }}</dt><dd>{{ row[1] }}</dd></div>}</dl>}`,
})
export class Details extends Screen {
  readonly rows: InputSignal<readonly (readonly [string, string | null])[]> =
    input.required<readonly (readonly [string, string | null])[]>()

  protected known(): readonly (readonly [string, string | null])[] {
    return this.rows().filter(([, value]) => value !== null && value !== '')
  }
}
