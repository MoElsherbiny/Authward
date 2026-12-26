import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  effect,
  Injector,
  type InputSignal,
  inject,
  input,
  type Signal,
  untracked,
  viewChild,
} from '@angular/core'
import { nextId, Screen } from './context'
import { CONTENTS } from './host'

/** A screen's frame: heading, optional subtitle, content. The heading takes focus on step change. */
@Component({
  selector: 'ag-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  template: `<section [attr.class]="cx('card')" [attr.aria-labelledby]="titleId" [attr.data-step]="step() ?? null">@if (ui().logo; as logo) {<img [attr.class]="cx('logo')" [attr.src]="logo.src" [attr.alt]="logo.alt" />}<h2 #heading [attr.class]="cx('title')" [id]="titleId" tabindex="-1">{{ title() }}</h2>@if (subtitle()) {<p [attr.class]="cx('subtitle')">{{ subtitle() }}</p>}<ng-content /></section>`,
})
export class Card extends Screen {
  readonly title: InputSignal<string> = input.required<string>()
  readonly subtitle: InputSignal<string | undefined> = input<string | undefined>()
  readonly step: InputSignal<string | undefined> = input<string | undefined>()
  protected readonly titleId: string = nextId()
  private readonly heading: Signal<ElementRef<HTMLHeadingElement> | undefined> =
    viewChild<ElementRef<HTMLHeadingElement>>('heading')

  constructor() {
    super()
    const injector = inject(Injector)
    let first = true
    effect(() => {
      this.step()
      if (first) {
        first = false
        return
      }
      untracked(() => afterNextRender(() => this.heading()?.nativeElement.focus(), { injector }))
    })
  }
}
